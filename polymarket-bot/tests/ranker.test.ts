import { describe, expect, it } from "vitest";
import { rankWallets } from "../src/analysis/ranker.js";
import type { WalletMetrics } from "../src/wallets/metrics.js";

function metrics(over: Partial<WalletMetrics>): WalletMetrics {
  return {
    wallet: over.wallet ?? "0xabc",
    realizedPnl: 0,
    unrealizedPnl: 0,
    totalPnl: 0,
    totalVolumeUsd: 10_000,
    roiPct: 10,
    winRate: 0.55,
    tradeCount: 30,
    closedTradeCount: 25,
    avgHoldHours: 24,
    sharpe: 0.5,
    recencyDays: 5,
    medianTradeUsd: 200,
    compositeScore: null,
    openLots: [],
    ...over,
  };
}

describe("rankWallets", () => {
  it("filters out wallets with too few closed trades", () => {
    const inputs = [
      metrics({ wallet: "0xa", closedTradeCount: 2 }),
      metrics({ wallet: "0xb", closedTradeCount: 30, roiPct: 50 }),
    ];
    const out = rankWallets(inputs, 10);
    expect(out.map((m) => m.wallet)).toEqual(["0xb"]);
  });

  it("filters out wallets with low median trade size (likely bots)", () => {
    const inputs = [
      metrics({ wallet: "0xa", medianTradeUsd: 5 }),
      metrics({ wallet: "0xb", medianTradeUsd: 200 }),
    ];
    expect(rankWallets(inputs, 10).map((m) => m.wallet)).toEqual(["0xb"]);
  });

  it("sorts higher ROI / win-rate / volume / sharpe / recency higher", () => {
    const high = metrics({
      wallet: "0xhigh",
      roiPct: 80,
      winRate: 0.8,
      totalVolumeUsd: 100_000,
      sharpe: 1.2,
      recencyDays: 1,
    });
    const low = metrics({
      wallet: "0xlow",
      roiPct: 5,
      winRate: 0.5,
      totalVolumeUsd: 5_000,
      sharpe: 0.1,
      recencyDays: 60,
    });
    const mid = metrics({
      wallet: "0xmid",
      roiPct: 30,
      winRate: 0.6,
      totalVolumeUsd: 30_000,
      sharpe: 0.5,
      recencyDays: 10,
    });
    const ranked = rankWallets([low, high, mid], 3);
    expect(ranked.map((m) => m.wallet)).toEqual(["0xhigh", "0xmid", "0xlow"]);
    expect(ranked[0].compositeScore).not.toBeNull();
  });

  it("returns at most topK", () => {
    const inputs = Array.from({ length: 50 }).map((_, i) =>
      metrics({ wallet: `0x${i.toString(16).padStart(40, "0")}`, roiPct: i }),
    );
    expect(rankWallets(inputs, 5)).toHaveLength(5);
  });
});
