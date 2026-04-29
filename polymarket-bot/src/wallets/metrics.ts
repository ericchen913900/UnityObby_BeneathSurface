import type { TradeRow } from "../data/types.js";

export interface WalletMetrics {
  wallet: string;
  realizedPnl: number;
  unrealizedPnl: number;
  totalPnl: number;
  totalVolumeUsd: number;
  roiPct: number;
  winRate: number;
  tradeCount: number;
  closedTradeCount: number;
  avgHoldHours: number;
  sharpe: number;
  recencyDays: number;
  medianTradeUsd: number;
  /** Filled in by ranker.ts; null until then. */
  compositeScore: number | null;
  openLots: Array<{ asset: string; size: number; avgPrice: number }>;
}

/** Optional mark-to-market input: tokenId -> current midpoint (0..1). */
export type MidpointMap = Map<string, number>;

interface Lot {
  size: number;
  price: number;
  timestamp: number;
}

/**
 * FIFO PnL accounting per (asset). On BUY we append a lot; on SELL we
 * consume lots oldest-first. Each consumed slice yields a realized return
 * (sellPrice - buyPrice) * matchedSize and a hold duration.
 *
 * Caveat: Polymarket positions also "settle" via on-chain redemption when
 * a market resolves. Those redemptions don't appear in /trades. So
 * realizedPnl here is *closed-by-trading* PnL only — the metric is still
 * directionally informative, but a holder who let everything redeem at $1
 * will look "flat" until we add a redemption-events feed (future work).
 */
export function computeWalletMetrics(
  wallet: string,
  trades: TradeRow[],
  midpoints?: MidpointMap,
): WalletMetrics {
  if (trades.length === 0) {
    return emptyMetrics(wallet);
  }

  const sorted = [...trades].sort((a, b) => a.timestamp - b.timestamp);
  const lotsByAsset = new Map<string, Lot[]>();
  const tradeSizesUsd: number[] = [];
  let realizedPnl = 0;
  let totalVolumeUsd = 0;
  let wins = 0;
  let losses = 0;
  const closedReturns: number[] = [];
  const holdDurationsSec: number[] = [];

  for (const t of sorted) {
    const sizeUsd = t.size * t.price;
    totalVolumeUsd += sizeUsd;
    tradeSizesUsd.push(sizeUsd);

    let lots = lotsByAsset.get(t.asset);
    if (!lots) {
      lots = [];
      lotsByAsset.set(t.asset, lots);
    }

    if (t.side === "BUY") {
      lots.push({ size: t.size, price: t.price, timestamp: t.timestamp });
      continue;
    }

    // SELL: consume oldest lots first
    let remaining = t.size;
    while (remaining > 1e-9 && lots.length > 0) {
      const lot = lots[0];
      const matched = Math.min(remaining, lot.size);
      const pnl = (t.price - lot.price) * matched;
      realizedPnl += pnl;
      const cost = lot.price * matched;
      if (cost > 0) closedReturns.push(pnl / cost);
      holdDurationsSec.push(t.timestamp - lot.timestamp);
      if (pnl > 0) wins++;
      else if (pnl < 0) losses++;
      lot.size -= matched;
      remaining -= matched;
      if (lot.size <= 1e-9) lots.shift();
    }
    // If `remaining > 0` here, the wallet sold more than it bought (likely
    // shorting via the opposite outcome token, or data gap). We drop it.
  }

  // Open lots → optional mark-to-market
  let unrealizedPnl = 0;
  const openLots: Array<{ asset: string; size: number; avgPrice: number }> = [];
  for (const [asset, lots] of lotsByAsset) {
    if (lots.length === 0) continue;
    const totalSize = lots.reduce((a, l) => a + l.size, 0);
    if (totalSize <= 1e-9) continue;
    const avgPrice = lots.reduce((a, l) => a + l.size * l.price, 0) / totalSize;
    openLots.push({ asset, size: totalSize, avgPrice });
    const mid = midpoints?.get(asset);
    if (mid != null) unrealizedPnl += (mid - avgPrice) * totalSize;
  }

  const totalPnl = realizedPnl + unrealizedPnl;
  const closedTradeCount = wins + losses;
  const winRate = closedTradeCount > 0 ? wins / closedTradeCount : 0;
  const roiPct = totalVolumeUsd > 0 ? (totalPnl / totalVolumeUsd) * 100 : 0;
  const avgHoldHours =
    holdDurationsSec.length > 0
      ? holdDurationsSec.reduce((a, b) => a + b, 0) / holdDurationsSec.length / 3600
      : 0;
  const sharpe = sharpeOfReturns(closedReturns);
  const lastTs = sorted[sorted.length - 1].timestamp;
  const recencyDays = (Date.now() / 1000 - lastTs) / 86400;
  const medianTradeUsd = median(tradeSizesUsd);

  return {
    wallet: wallet.toLowerCase(),
    realizedPnl,
    unrealizedPnl,
    totalPnl,
    totalVolumeUsd,
    roiPct,
    winRate,
    tradeCount: trades.length,
    closedTradeCount,
    avgHoldHours,
    sharpe,
    recencyDays,
    medianTradeUsd,
    compositeScore: null,
    openLots,
  };
}

function emptyMetrics(wallet: string): WalletMetrics {
  return {
    wallet: wallet.toLowerCase(),
    realizedPnl: 0,
    unrealizedPnl: 0,
    totalPnl: 0,
    totalVolumeUsd: 0,
    roiPct: 0,
    winRate: 0,
    tradeCount: 0,
    closedTradeCount: 0,
    avgHoldHours: 0,
    sharpe: 0,
    recencyDays: Infinity,
    medianTradeUsd: 0,
    compositeScore: null,
    openLots: [],
  };
}

function sharpeOfReturns(returns: number[]): number {
  if (returns.length < 2) return 0;
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance =
    returns.reduce((a, b) => a + (b - mean) * (b - mean), 0) / (returns.length - 1);
  const std = Math.sqrt(variance);
  if (std < 1e-9) return 0;
  return mean / std;
}

function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const sorted = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}
