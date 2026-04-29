/**
 * Build the candidate set, scan each wallet for 90-day trades, compute
 * metrics, rank, and write top-K to data/rankings.csv. No trading.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { rankWallets } from "../src/analysis/ranker.js";
import { getConfig } from "../src/config.js";
import { logger } from "../src/logger.js";
import { computeWalletMetrics, type WalletMetrics } from "../src/wallets/metrics.js";
import { buildCandidateSet } from "../src/wallets/seedSet.js";
import { scanWallet } from "../src/wallets/walletScanner.js";

const MAX_CANDIDATES = Number(process.env.SCAN_MAX_CANDIDATES ?? 100);

async function main() {
  const cfg = getConfig();
  logger.info({ lookbackDays: cfg.SCAN_LOOKBACK_DAYS, topK: cfg.TOP_K }, "scan-leaderboard start");

  const seeds = (await buildCandidateSet(200)).slice(0, MAX_CANDIDATES);
  const metrics: WalletMetrics[] = [];
  let i = 0;
  for (const s of seeds) {
    i++;
    const { trades } = await scanWallet(s.proxyWallet, cfg.SCAN_LOOKBACK_DAYS);
    const m = computeWalletMetrics(s.proxyWallet, trades);
    metrics.push(m);
    if (i % 10 === 0) {
      logger.info({ i, total: seeds.length }, "scanning…");
    }
  }

  const ranked = rankWallets(metrics, cfg.TOP_K, { minMedianUsd: cfg.MIN_TRADE_SIZE_USD });
  const out = [
    "rank,wallet,score,roi_pct,win_rate,realized_pnl,total_volume_usd,trade_count,avg_hold_hours,sharpe,recency_days,median_trade_usd",
    ...ranked.map((m, idx) =>
      [
        idx + 1,
        m.wallet,
        m.compositeScore?.toFixed(3) ?? "",
        m.roiPct.toFixed(2),
        m.winRate.toFixed(3),
        m.realizedPnl.toFixed(2),
        m.totalVolumeUsd.toFixed(0),
        m.tradeCount,
        m.avgHoldHours.toFixed(1),
        m.sharpe.toFixed(3),
        m.recencyDays.toFixed(1),
        m.medianTradeUsd.toFixed(0),
      ].join(","),
    ),
  ].join("\n");
  const path = resolve("data/rankings.csv");
  writeFileSync(path, out);
  logger.info({ path, top: ranked.length }, "rankings written");

  // Console table for quick inspection
  // eslint-disable-next-line no-console
  console.table(
    ranked.slice(0, 20).map((m, idx) => ({
      "#": idx + 1,
      wallet: m.wallet.slice(0, 10) + "…",
      score: m.compositeScore?.toFixed(2),
      "roi%": m.roiPct.toFixed(1),
      win: m.winRate.toFixed(2),
      pnl: m.realizedPnl.toFixed(0),
      vol: m.totalVolumeUsd.toFixed(0),
      n: m.tradeCount,
      "rec_d": m.recencyDays.toFixed(1),
    })),
  );
}

main().catch((err) => {
  logger.error({ err }, "scan-leaderboard failed");
  process.exit(1);
});
