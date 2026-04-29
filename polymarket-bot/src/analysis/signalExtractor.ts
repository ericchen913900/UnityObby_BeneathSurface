import type { TradeRow } from "../data/types.js";
import type { WalletMetrics } from "../wallets/metrics.js";

export interface CopySignal {
  asset: string;
  conditionId: string;
  side: "BUY" | "SELL";
  consensusCount: number;
  totalSizeUsd: number;
  avgPrice: number;
  wallets: Array<{
    address: string;
    sizeUsd: number;
    price: number;
    timestamp: number;
    walletScore: number;
    walletRoi: number;
  }>;
  title?: string;
}

export interface SignalInput {
  topWallets: WalletMetrics[];
  /** wallet -> its trades within the last 90d */
  tradesByWallet: Map<string, TradeRow[]>;
  signalWindowHours: number;
  minConsensus: number;
}

/**
 * Find recent positions that the top-K wallets are *opening* (or adding to).
 * A signal fires when ≥ minConsensus distinct top wallets have BUY-side trades
 * on the same `asset` within the last `signalWindowHours`.
 */
export function extractSignals(input: SignalInput): CopySignal[] {
  const cutoff = Math.floor(Date.now() / 1000) - input.signalWindowHours * 3600;
  const byAsset = new Map<string, CopySignal>();

  const scoreByWallet = new Map<string, WalletMetrics>();
  for (const w of input.topWallets) scoreByWallet.set(w.wallet, w);

  for (const wallet of input.topWallets) {
    const trades = input.tradesByWallet.get(wallet.wallet) ?? [];
    for (const t of trades) {
      if (t.timestamp < cutoff) continue;
      if (t.side !== "BUY") continue;
      const sizeUsd = t.size * t.price;
      let entry = byAsset.get(t.asset);
      if (!entry) {
        entry = {
          asset: t.asset,
          conditionId: t.conditionId,
          side: "BUY",
          consensusCount: 0,
          totalSizeUsd: 0,
          avgPrice: 0,
          wallets: [],
          title: t.title,
        };
        byAsset.set(t.asset, entry);
      }
      // Dedup: count each wallet at most once toward consensus, but keep
      // its largest-size buy as the representative entry.
      const existing = entry.wallets.find((w) => w.address === wallet.wallet);
      if (existing) {
        if (sizeUsd > existing.sizeUsd) {
          existing.sizeUsd = sizeUsd;
          existing.price = t.price;
          existing.timestamp = t.timestamp;
        }
      } else {
        entry.wallets.push({
          address: wallet.wallet,
          sizeUsd,
          price: t.price,
          timestamp: t.timestamp,
          walletScore: wallet.compositeScore ?? 0,
          walletRoi: wallet.roiPct,
        });
        entry.consensusCount = entry.wallets.length;
      }
      entry.totalSizeUsd = entry.wallets.reduce((a, w) => a + w.sizeUsd, 0);
      entry.avgPrice =
        entry.wallets.reduce((a, w) => a + w.price * w.sizeUsd, 0) / entry.totalSizeUsd;
    }
  }

  const signals = Array.from(byAsset.values()).filter(
    (s) => s.consensusCount >= input.minConsensus,
  );
  signals.sort((a, b) => {
    if (b.consensusCount !== a.consensusCount) return b.consensusCount - a.consensusCount;
    return b.totalSizeUsd - a.totalSizeUsd;
  });
  return signals;
}
