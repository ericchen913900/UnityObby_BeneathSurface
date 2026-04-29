import { describe, expect, it } from "vitest";
import type { TradeRow } from "../src/data/types.js";
import { computeWalletMetrics } from "../src/wallets/metrics.js";

const baseTs = 1_700_000_000;

function trade(p: Partial<TradeRow>): TradeRow {
  return {
    proxyWallet: "0xabc",
    conditionId: "cond-A",
    asset: "TOKEN_A",
    side: "BUY",
    size: 100,
    price: 0.5,
    timestamp: baseTs,
    ...p,
  } as TradeRow;
}

describe("computeWalletMetrics — FIFO accounting", () => {
  it("returns empty metrics for an empty trade list", () => {
    const m = computeWalletMetrics("0x1", []);
    expect(m.tradeCount).toBe(0);
    expect(m.realizedPnl).toBe(0);
    expect(m.totalVolumeUsd).toBe(0);
    expect(m.compositeScore).toBeNull();
  });

  it("realizes a winning round-trip", () => {
    const trades: TradeRow[] = [
      trade({ side: "BUY", size: 100, price: 0.5, timestamp: baseTs }),
      trade({ side: "SELL", size: 100, price: 0.8, timestamp: baseTs + 3600 }),
    ];
    const m = computeWalletMetrics("0x1", trades);
    expect(m.realizedPnl).toBeCloseTo(30, 6); // (0.8 - 0.5) * 100
    expect(m.closedTradeCount).toBe(1);
    expect(m.winRate).toBe(1);
    expect(m.totalVolumeUsd).toBeCloseTo(50 + 80, 6);
    expect(m.openLots.length).toBe(0);
  });

  it("realizes a losing round-trip", () => {
    const trades: TradeRow[] = [
      trade({ side: "BUY", size: 100, price: 0.7 }),
      trade({ side: "SELL", size: 100, price: 0.2, timestamp: baseTs + 3600 }),
    ];
    const m = computeWalletMetrics("0x1", trades);
    expect(m.realizedPnl).toBeCloseTo(-50, 6);
    expect(m.winRate).toBe(0);
  });

  it("FIFO matches oldest lot first across multiple buys", () => {
    const trades: TradeRow[] = [
      trade({ side: "BUY", size: 50, price: 0.4, timestamp: baseTs }),
      trade({ side: "BUY", size: 50, price: 0.6, timestamp: baseTs + 100 }),
      trade({ side: "SELL", size: 50, price: 0.8, timestamp: baseTs + 200 }),
    ];
    const m = computeWalletMetrics("0x1", trades);
    // Should match the 0.4 lot first → 50 * (0.8 - 0.4) = 20
    expect(m.realizedPnl).toBeCloseTo(20, 6);
    expect(m.openLots).toHaveLength(1);
    expect(m.openLots[0].avgPrice).toBeCloseTo(0.6, 6);
    expect(m.openLots[0].size).toBeCloseTo(50, 6);
  });

  it("partial sell consumes only what it needs", () => {
    const trades: TradeRow[] = [
      trade({ side: "BUY", size: 100, price: 0.5 }),
      trade({ side: "SELL", size: 30, price: 0.9, timestamp: baseTs + 100 }),
    ];
    const m = computeWalletMetrics("0x1", trades);
    expect(m.realizedPnl).toBeCloseTo(0.4 * 30, 6);
    expect(m.openLots[0].size).toBeCloseTo(70, 6);
  });

  it("isolates PnL per asset (different tokens don't cross)", () => {
    const trades: TradeRow[] = [
      trade({ asset: "A", side: "BUY", size: 100, price: 0.5 }),
      trade({ asset: "B", side: "BUY", size: 100, price: 0.5 }),
      trade({ asset: "A", side: "SELL", size: 100, price: 0.8, timestamp: baseTs + 100 }),
      trade({ asset: "B", side: "SELL", size: 100, price: 0.2, timestamp: baseTs + 200 }),
    ];
    const m = computeWalletMetrics("0x1", trades);
    expect(m.realizedPnl).toBeCloseTo(30 - 30, 6);
    expect(m.closedTradeCount).toBe(2);
    expect(m.winRate).toBeCloseTo(0.5, 6);
  });

  it("marks open positions to market when midpoints are provided", () => {
    const trades: TradeRow[] = [
      trade({ side: "BUY", size: 100, price: 0.4, timestamp: baseTs }),
    ];
    const m = computeWalletMetrics("0x1", trades, new Map([["TOKEN_A", 0.7]]));
    expect(m.unrealizedPnl).toBeCloseTo(30, 6); // (0.7 - 0.4) * 100
    expect(m.totalPnl).toBeCloseTo(30, 6);
  });

  it("computes recencyDays from the most recent trade", () => {
    const oneDayAgo = Math.floor(Date.now() / 1000) - 86400;
    const m = computeWalletMetrics("0x1", [
      trade({ timestamp: oneDayAgo - 3600, side: "BUY" }),
      trade({ timestamp: oneDayAgo, side: "BUY", asset: "B" }),
    ]);
    expect(m.recencyDays).toBeGreaterThanOrEqual(0.99);
    expect(m.recencyDays).toBeLessThan(1.1);
  });
});
