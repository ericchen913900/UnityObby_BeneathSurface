import { decide, type AiDecision } from "../ai/decision.js";
import { enrichSignal } from "../analysis/marketEnricher.js";
import { rankWallets } from "../analysis/ranker.js";
import { extractSignals, type CopySignal } from "../analysis/signalExtractor.js";
import { getConfig } from "../config.js";
import type { TradeRow } from "../data/types.js";
import { logger } from "../logger.js";
import { getDb } from "../store/db.js";
import { buildOrder } from "../trading/orderBuilder.js";
import { executeOrder, type ExecutionResult } from "../trading/executor.js";
import type { RiskState } from "../trading/riskGuard.js";
import { computeWalletMetrics, type WalletMetrics } from "../wallets/metrics.js";
import { buildCandidateSet } from "../wallets/seedSet.js";
import { scanWallet } from "../wallets/walletScanner.js";

export interface CycleReport {
  candidatesScanned: number;
  topWallets: number;
  signals: number;
  decisions: number;
  executed: number;
  blocked: number;
}

export async function runOneCycle(
  opts: { maxCandidates?: number } = {},
): Promise<CycleReport> {
  const cfg = getConfig();
  const db = getDb();
  const report: CycleReport = {
    candidatesScanned: 0,
    topWallets: 0,
    signals: 0,
    decisions: 0,
    executed: 0,
    blocked: 0,
  };

  // 1. Seed
  const seeds = await buildCandidateSet(200);
  const candidates = opts.maxCandidates ? seeds.slice(0, opts.maxCandidates) : seeds;

  // 2. Scan + 3. Score
  const tradesByWallet = new Map<string, TradeRow[]>();
  const metrics: WalletMetrics[] = [];
  for (const seed of candidates) {
    const { trades } = await scanWallet(seed.proxyWallet, cfg.SCAN_LOOKBACK_DAYS);
    tradesByWallet.set(seed.proxyWallet, trades);
    const m = computeWalletMetrics(seed.proxyWallet, trades);
    metrics.push(m);
    report.candidatesScanned++;
    persistWalletMetrics(m);
  }

  // 4. Rank
  const top = rankWallets(metrics, cfg.TOP_K, { minMedianUsd: cfg.MIN_TRADE_SIZE_USD });
  report.topWallets = top.length;
  if (top.length === 0) {
    logger.warn("no wallets passed eligibility filters; skipping signals");
    return report;
  }
  for (const t of top) persistWalletMetrics(t); // re-persist now with composite score

  // 5. Signals
  const signals = extractSignals({
    topWallets: top,
    tradesByWallet,
    signalWindowHours: cfg.SIGNAL_WINDOW_HOURS,
    minConsensus: cfg.MIN_CONSENSUS,
  });
  report.signals = signals.length;
  logger.info(
    { signalCount: signals.length, topK: top.length },
    "signal extraction complete",
  );

  if (signals.length === 0) return report;

  // 6-9. Enrich, AI, risk, execute (per signal)
  const recentDecisions = loadRecentDecisions(5);
  const riskState = computeRiskState();

  for (const s of signals.slice(0, 10)) {
    const enriched = await enrichSignal(s, { maxSpread: 0.02, minDepthUsd: 500 });
    const signalId = persistSignal(s);
    if (!enriched.liquidityOk) {
      logger.debug({ asset: s.asset }, "skipping illiquid signal");
      continue;
    }

    const decision = await decideSafely(enriched, riskState, recentDecisions);
    if (!decision) continue;
    const decisionId = persistDecision(signalId, decision);
    report.decisions++;

    if (decision.action === "skip" || decision.confidence < cfg.MIN_CONFIDENCE) {
      logger.info(
        {
          asset: s.asset,
          confidence: decision.confidence,
          rationale: decision.rationale,
        },
        "AI declined to trade",
      );
      continue;
    }

    const order = buildOrder(decision, { tickSize: enriched.tickSize, negRisk: enriched.negRisk });
    const result: ExecutionResult = await executeOrder(decisionId, order, riskState);
    if (result.status === "live" || result.status === "dry") {
      report.executed++;
      riskState.totalExposureUsd += order.sizeUsd;
      riskState.openPositionsByToken.add(order.tokenID);
    } else if (result.status === "blocked" || result.status === "failed") {
      report.blocked++;
    }
  }

  return report;

  function persistWalletMetrics(m: WalletMetrics) {
    db.prepare(
      `INSERT OR REPLACE INTO wallet_metrics
       (wallet, computed_at, realized_pnl, unrealized_pnl, total_pnl,
        total_volume_usd, roi_pct, win_rate, trade_count, avg_hold_hours,
        sharpe, recency_days, median_trade_usd, composite_score)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      m.wallet,
      Math.floor(Date.now() / 1000),
      m.realizedPnl,
      m.unrealizedPnl,
      m.totalPnl,
      m.totalVolumeUsd,
      m.roiPct,
      m.winRate,
      m.tradeCount,
      m.avgHoldHours,
      m.sharpe,
      m.recencyDays,
      m.medianTradeUsd,
      m.compositeScore,
    );
  }

  function persistSignal(s: CopySignal): number {
    const info = db.prepare(
      `INSERT INTO signals (detected_at, asset, condition_id, side, consensus_count, total_size_usd, wallets_json)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      Math.floor(Date.now() / 1000),
      s.asset,
      s.conditionId,
      s.side,
      s.consensusCount,
      s.totalSizeUsd,
      JSON.stringify(s.wallets),
    );
    return Number(info.lastInsertRowid);
  }

  function persistDecision(signalId: number, d: AiDecision): number {
    const info = db.prepare(
      `INSERT INTO ai_decisions
       (signal_id, decided_at, action, token_id, side, size_usd, limit_price, confidence, rationale, raw_response)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      signalId,
      Math.floor(Date.now() / 1000),
      d.action,
      d.tokenId,
      d.side,
      d.sizeUsd,
      d.limitPrice,
      d.confidence,
      d.rationale,
      JSON.stringify(d),
    );
    return Number(info.lastInsertRowid);
  }
}

async function decideSafely(
  signal: Awaited<ReturnType<typeof enrichSignal>>,
  riskState: RiskState,
  recentDecisions: Array<{ action: string; confidence: number }>,
): Promise<AiDecision | null> {
  const cfg = getConfig();
  try {
    return await decide({
      signal,
      portfolio: {
        usdcBalance: 0,
        openPositions: Array.from(riskState.openPositionsByToken).map((tokenId) => ({
          tokenId,
          size: 0,
          avgPrice: 0,
        })),
      },
      caps: {
        maxTradeUsd: cfg.MAX_TRADE_USD,
        dailyLossRemainingUsd: cfg.MAX_DAILY_LOSS_USD - riskState.realizedLossTodayUsd,
        maxExposureRemainingUsd: cfg.MAX_EXPOSURE_USD - riskState.totalExposureUsd,
        minConfidence: cfg.MIN_CONFIDENCE,
      },
      recentDecisions,
    });
  } catch (err) {
    logger.error({ err, asset: signal.asset }, "AI decision failed");
    return null;
  }
}

function computeRiskState(): RiskState {
  const db = getDb();
  const startOfDay = Math.floor(new Date().setUTCHours(0, 0, 0, 0) / 1000);
  // Simple proxy: assume each filled order's fill price * size is exposure;
  // realized loss tracked by linked our_fills (none yet in v1).
  const exposureRow = db
    .prepare(`SELECT COALESCE(SUM(size_usd), 0) AS total FROM our_orders WHERE status = 'live'`)
    .get() as { total: number };
  const lossRow = db
    .prepare(
      `SELECT COALESCE(SUM(0), 0) AS loss FROM our_fills WHERE filled_at >= ?`,
    )
    .get(startOfDay) as { loss: number };
  const tokensRow = db
    .prepare(`SELECT DISTINCT token_id FROM our_orders WHERE status = 'live'`)
    .all() as Array<{ token_id: string }>;
  return {
    totalExposureUsd: exposureRow.total,
    realizedLossTodayUsd: lossRow.loss,
    openPositionsByToken: new Set(tokensRow.map((r) => r.token_id)),
  };
}

function loadRecentDecisions(n: number): Array<{ action: string; confidence: number }> {
  const db = getDb();
  const rows = db
    .prepare(`SELECT action, confidence FROM ai_decisions ORDER BY decided_at DESC LIMIT ?`)
    .all(n) as Array<{ action: string; confidence: number }>;
  return rows;
}
