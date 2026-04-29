import { Side } from "@polymarket/clob-client";
import type { AiDecision } from "../ai/decision.js";

export interface BuiltOrder {
  tokenID: string;
  price: number;
  side: Side;
  size: number;
  tickSize: string;
  negRisk: boolean;
  sizeUsd: number;
}

/**
 * Convert an AI decision (USD-denominated) into a CLOB-ready order
 * (outcome-token-denominated). Snaps price to the market tick size.
 */
export function buildOrder(
  decision: AiDecision,
  market: { tickSize: string; negRisk: boolean },
): BuiltOrder {
  const tick = Number(market.tickSize);
  const price = Math.max(tick, Math.round(decision.limitPrice / tick) * tick);
  const size = Math.max(0, decision.sizeUsd / price);
  return {
    tokenID: decision.tokenId,
    price: roundDp(price, 4),
    side: decision.side === "BUY" ? Side.BUY : Side.SELL,
    size: roundDp(size, 4),
    tickSize: market.tickSize,
    negRisk: market.negRisk,
    sizeUsd: roundDp(size * price, 2),
  };
}

function roundDp(x: number, dp: number): number {
  const f = Math.pow(10, dp);
  return Math.round(x * f) / f;
}
