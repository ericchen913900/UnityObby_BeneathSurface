import type { WalletMetrics } from "../wallets/metrics.js";

export interface RankWeights {
  roi: number;
  winRate: number;
  volume: number;
  sharpe: number;
  recency: number;
}

export const DEFAULT_WEIGHTS: RankWeights = {
  roi: 0.35,
  winRate: 0.25,
  volume: 0.15,
  sharpe: 0.15,
  recency: 0.10,
};

interface Stat {
  mean: number;
  std: number;
}

function statOf(xs: number[]): Stat {
  if (xs.length === 0) return { mean: 0, std: 1 };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  const variance =
    xs.length > 1 ? xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length - 1) : 0;
  const std = Math.sqrt(variance) || 1;
  return { mean, std };
}

function z(x: number, s: Stat): number {
  return (x - s.mean) / s.std;
}

/**
 * Rank wallets by a composite z-score across roi/winRate/volume/sharpe/recency.
 *
 * Filters: drop wallets with fewer than `minClosedTrades` closed trades
 * (statistically meaningless), or with `medianTradeUsd < minMedianUsd` (likely
 * automated dust traders that won't translate when you copy them).
 *
 * Recency uses negative `recencyDays` so that more recent activity scores
 * higher. Wallets that haven't traded in months get pushed down.
 */
export function rankWallets(
  metrics: WalletMetrics[],
  topK: number,
  opts: {
    weights?: RankWeights;
    minClosedTrades?: number;
    minMedianUsd?: number;
    minVolumeUsd?: number;
  } = {},
): WalletMetrics[] {
  const w = opts.weights ?? DEFAULT_WEIGHTS;
  const minClosed = opts.minClosedTrades ?? 5;
  const minMedian = opts.minMedianUsd ?? 50;
  const minVolume = opts.minVolumeUsd ?? 500;

  const eligible = metrics.filter(
    (m) =>
      m.closedTradeCount >= minClosed &&
      m.medianTradeUsd >= minMedian &&
      m.totalVolumeUsd >= minVolume &&
      Number.isFinite(m.recencyDays),
  );
  if (eligible.length === 0) return [];

  const sRoi = statOf(eligible.map((m) => m.roiPct));
  const sWin = statOf(eligible.map((m) => m.winRate));
  const sVol = statOf(eligible.map((m) => Math.log1p(m.totalVolumeUsd)));
  const sSharpe = statOf(eligible.map((m) => m.sharpe));
  const sRec = statOf(eligible.map((m) => -m.recencyDays));

  for (const m of eligible) {
    m.compositeScore =
      w.roi * z(m.roiPct, sRoi) +
      w.winRate * z(m.winRate, sWin) +
      w.volume * z(Math.log1p(m.totalVolumeUsd), sVol) +
      w.sharpe * z(m.sharpe, sSharpe) +
      w.recency * z(-m.recencyDays, sRec);
  }
  eligible.sort((a, b) => (b.compositeScore ?? 0) - (a.compositeScore ?? 0));
  return eligible.slice(0, topK);
}
