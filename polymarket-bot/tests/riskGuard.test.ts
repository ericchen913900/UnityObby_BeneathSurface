import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { Side } from "@polymarket/clob-client";
import { checkRisk, type RiskCaps, type RiskState } from "../src/trading/riskGuard.js";

const KILL = resolve(".kill");

function order(over: Partial<{ tokenID: string; size: number; price: number; sizeUsd: number; side: Side; tickSize: string; negRisk: boolean }> = {}) {
  return {
    tokenID: over.tokenID ?? "TOK_1",
    price: over.price ?? 0.5,
    side: over.side ?? Side.BUY,
    size: over.size ?? 20,
    tickSize: over.tickSize ?? "0.01",
    negRisk: over.negRisk ?? false,
    sizeUsd: over.sizeUsd ?? 10,
  };
}

const caps: RiskCaps = {
  maxTradeUsd: 25,
  maxDailyLossUsd: 50,
  maxExposureUsd: 100,
};

function emptyState(): RiskState {
  return {
    realizedLossTodayUsd: 0,
    totalExposureUsd: 0,
    openPositionsByToken: new Set<string>(),
  };
}

afterEach(() => {
  if (existsSync(KILL)) unlinkSync(KILL);
});

describe("checkRisk", () => {
  it("passes a normal small order", () => {
    const r = checkRisk(order({ sizeUsd: 10 }), emptyState(), caps);
    expect(r.ok).toBe(true);
  });

  it("blocks when kill-switch file exists", () => {
    writeFileSync(KILL, "halt");
    const r = checkRisk(order(), emptyState(), caps);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("kill-switch");
  });

  it("blocks when sizeUsd exceeds per-trade cap", () => {
    const r = checkRisk(order({ sizeUsd: 100 }), emptyState(), caps);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("MAX_TRADE_USD");
  });

  it("blocks when daily loss already breached", () => {
    const state = emptyState();
    state.realizedLossTodayUsd = 60;
    const r = checkRisk(order({ sizeUsd: 5 }), state, caps);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("daily loss");
  });

  it("blocks when adding to exposure would exceed total cap", () => {
    const state = emptyState();
    state.totalExposureUsd = 95;
    const r = checkRisk(order({ sizeUsd: 10 }), state, caps);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("exposure");
  });

  it("blocks duplicate position in the same token", () => {
    const state = emptyState();
    state.openPositionsByToken.add("TOK_1");
    const r = checkRisk(order({ tokenID: "TOK_1" }), state, caps);
    expect(r.ok).toBe(false);
    expect(r.reason).toContain("already holding");
  });

  it("blocks zero / negative size", () => {
    expect(checkRisk(order({ sizeUsd: 0 }), emptyState(), caps).ok).toBe(false);
    expect(checkRisk(order({ sizeUsd: -1 }), emptyState(), caps).ok).toBe(false);
  });
});
