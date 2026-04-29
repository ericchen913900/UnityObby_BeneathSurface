import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { getConfig } from "../config.js";
import type { BuiltOrder } from "./orderBuilder.js";

export interface RiskState {
  realizedLossTodayUsd: number;
  totalExposureUsd: number;
  openPositionsByToken: Set<string>;
}

export interface RiskCaps {
  maxTradeUsd: number;
  maxDailyLossUsd: number;
  maxExposureUsd: number;
}

export interface RiskCheck {
  ok: boolean;
  reason?: string;
}

/**
 * Pre-trade safety check. Failing any rule blocks the order.
 *
 * Rules:
 *  1. Kill-switch file exists -> halt.
 *  2. Per-trade USD cap.
 *  3. Daily realized-loss cap.
 *  4. Total exposure cap (existing + this order).
 *  5. Duplicate position (same token already held).
 *  6. Order size sanity (positive, non-zero).
 */
export function checkRisk(
  order: BuiltOrder,
  state: RiskState,
  caps: RiskCaps = defaultCaps(),
): RiskCheck {
  const cfg = getConfig();
  const killPath = resolve(cfg.KILL_SWITCH_FILE);
  if (existsSync(killPath)) {
    return { ok: false, reason: `kill-switch active (${cfg.KILL_SWITCH_FILE})` };
  }

  if (order.size <= 0 || order.sizeUsd <= 0) {
    return { ok: false, reason: "order size is zero or negative" };
  }
  if (order.sizeUsd > caps.maxTradeUsd) {
    return { ok: false, reason: `sizeUsd ${order.sizeUsd} > MAX_TRADE_USD ${caps.maxTradeUsd}` };
  }
  if (state.realizedLossTodayUsd >= caps.maxDailyLossUsd) {
    return {
      ok: false,
      reason: `daily loss ${state.realizedLossTodayUsd} >= cap ${caps.maxDailyLossUsd}`,
    };
  }
  if (state.totalExposureUsd + order.sizeUsd > caps.maxExposureUsd) {
    return {
      ok: false,
      reason: `exposure ${state.totalExposureUsd}+${order.sizeUsd} > cap ${caps.maxExposureUsd}`,
    };
  }
  if (state.openPositionsByToken.has(order.tokenID)) {
    return { ok: false, reason: `already holding ${order.tokenID}` };
  }
  return { ok: true };
}

export function defaultCaps(): RiskCaps {
  const cfg = getConfig();
  return {
    maxTradeUsd: cfg.MAX_TRADE_USD,
    maxDailyLossUsd: cfg.MAX_DAILY_LOSS_USD,
    maxExposureUsd: cfg.MAX_EXPOSURE_USD,
  };
}
