import type { BetaTool } from "@anthropic-ai/sdk/resources/beta/messages/messages.js";
import { getConfig } from "../config.js";
import { logger } from "../logger.js";
import type { EnrichedSignal } from "../analysis/marketEnricher.js";
import { getAnthropic } from "./claude.js";

export interface AiDecision {
  action: "buy" | "skip";
  tokenId: string;
  side: "BUY" | "SELL";
  sizeUsd: number;
  limitPrice: number;
  confidence: number;
  rationale: string;
}

export interface DecisionContext {
  signal: EnrichedSignal;
  portfolio: {
    usdcBalance: number;
    openPositions: Array<{ tokenId: string; size: number; avgPrice: number }>;
  };
  caps: {
    maxTradeUsd: number;
    dailyLossRemainingUsd: number;
    maxExposureRemainingUsd: number;
    minConfidence: number;
  };
  recentDecisions: Array<{ action: string; confidence: number; outcome?: string }>;
}

const SYSTEM_PROMPT = `You are the trading brain of a Polymarket copy-trading bot.

You receive ONE signal at a time: a basket of "smart-money" wallets (top 90-day performers) have all just bought the same outcome token. Your job is to decide whether to follow them, and if so, with what size and limit price.

Decision rules:
1. Output via the make_decision tool ONLY. Never reply in plain text.
2. Set action="skip" if any of these are true:
   - The market is illiquid (signal.liquidityOk is false).
   - The signal is too stale (most recent wallet entry > 36h old) OR the consensus is weak (< 3 wallets).
   - The current ask price has moved more than 5% above the smart-money average entry — copying now means buying near the top.
   - The market resolves in less than 6 hours (no time for thesis to play out).
   - You don't have enough conviction for confidence >= the minConfidence cap.
3. If action="buy":
   - tokenId MUST equal signal.asset.
   - side MUST be "BUY".
   - sizeUsd in [1, caps.maxTradeUsd]. Scale with consensus strength and your confidence; do not max out unless every wallet has ROI > 50%.
   - limitPrice should be at most signal.bestAsk (don't pay through the book) and at least signal.avgPrice (don't insist on a better price than the smart money).
   - confidence in [0,1] reflects: smart-money agreement, your view of the question, time-to-resolution, liquidity.
4. rationale must cite specific data points (wallet count, their ROIs, the price gap, time-to-resolution). Max 300 chars.

Avoid common failure modes:
- Front-runs: if total smart-money size is < $5,000 across all wallets, the signal is probably not material — skip.
- Sucker bets: if the market endDate is past, skip.
- Doubling-down: if you already hold a position in this token, skip (handled by risk guard but you should also check).`;

const tool: BetaTool = {
  name: "make_decision",
  description: "Emit the trading decision for the current copy-trade signal.",
  input_schema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["buy", "skip"] },
      tokenId: { type: "string", description: "ERC1155 outcome token id (= signal.asset)" },
      side: { type: "string", enum: ["BUY", "SELL"] },
      sizeUsd: { type: "number", minimum: 0 },
      limitPrice: { type: "number", minimum: 0, maximum: 1 },
      confidence: { type: "number", minimum: 0, maximum: 1 },
      rationale: { type: "string", maxLength: 400 },
    },
    required: ["action", "tokenId", "side", "sizeUsd", "limitPrice", "confidence", "rationale"],
  },
};

export async function decide(ctx: DecisionContext): Promise<AiDecision> {
  const cfg = getConfig();
  const anthropic = getAnthropic();

  const userPayload = JSON.stringify(serializeContext(ctx), null, 2);

  // Use the beta endpoint so we can mark the system prompt as cacheable;
  // dramatic cost cut when many signals are scored in the same cycle.
  const response = await anthropic.beta.messages.create({
    model: cfg.ANTHROPIC_MODEL,
    max_tokens: 1024,
    system: [
      {
        type: "text",
        text: SYSTEM_PROMPT,
        cache_control: { type: "ephemeral" },
      },
    ],
    tools: [tool],
    tool_choice: { type: "tool", name: "make_decision" },
    messages: [{ role: "user", content: userPayload }],
  });

  const toolUse = response.content.find((b) => b.type === "tool_use");
  if (!toolUse || toolUse.type !== "tool_use") {
    logger.error({ stop: response.stop_reason }, "Claude did not return tool_use");
    throw new Error("Claude did not return a structured decision");
  }
  const decision = toolUse.input as AiDecision;

  // Defensive normalization
  decision.action = decision.action === "buy" ? "buy" : "skip";
  decision.confidence = clamp(decision.confidence, 0, 1);
  decision.limitPrice = clamp(decision.limitPrice, 0, 1);
  decision.sizeUsd = Math.max(0, decision.sizeUsd);

  return decision;
}

function clamp(x: number, lo: number, hi: number): number {
  if (!Number.isFinite(x)) return lo;
  return Math.max(lo, Math.min(hi, x));
}

function serializeContext(ctx: DecisionContext): unknown {
  const s = ctx.signal;
  return {
    signal: {
      asset: s.asset,
      conditionId: s.conditionId,
      title: s.market?.question ?? s.title ?? null,
      category: s.market?.category ?? null,
      endDate: s.market?.endDate ?? null,
      consensusCount: s.consensusCount,
      totalSizeUsd: round(s.totalSizeUsd),
      smartMoneyAvgPrice: round(s.avgPrice),
      bestBid: s.bestBid,
      bestAsk: s.bestAsk,
      spread: s.spread,
      depthBidUsd: round(s.depthBidUsd),
      depthAskUsd: round(s.depthAskUsd),
      liquidityOk: s.liquidityOk,
      tickSize: s.tickSize,
      negRisk: s.negRisk,
      wallets: s.wallets.map((w) => ({
        addr: w.address,
        sizeUsd: round(w.sizeUsd),
        price: round(w.price),
        ageHours: round((Date.now() / 1000 - w.timestamp) / 3600, 1),
        score: round(w.walletScore, 2),
        roi90dPct: round(w.walletRoi, 1),
      })),
    },
    portfolio: ctx.portfolio,
    caps: ctx.caps,
    recentDecisions: ctx.recentDecisions,
    nowIso: new Date().toISOString(),
  };
}

function round(x: number, dp = 4): number {
  const f = Math.pow(10, dp);
  return Math.round(x * f) / f;
}
