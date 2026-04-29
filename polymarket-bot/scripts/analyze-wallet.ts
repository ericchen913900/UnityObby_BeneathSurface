/**
 * Deep-dive on a single wallet address.
 * Usage: npm run analyze -- 0xABC...
 */
import { getConfig } from "../src/config.js";
import { logger } from "../src/logger.js";
import { computeWalletMetrics } from "../src/wallets/metrics.js";
import { scanWallet } from "../src/wallets/walletScanner.js";

async function main() {
  const wallet = process.argv[2];
  if (!wallet || !/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
    console.error("Usage: npm run analyze -- 0xABC...");
    process.exit(1);
  }
  const cfg = getConfig();
  logger.info({ wallet, lookbackDays: cfg.SCAN_LOOKBACK_DAYS }, "analyzing");

  const { trades } = await scanWallet(wallet, cfg.SCAN_LOOKBACK_DAYS);
  const m = computeWalletMetrics(wallet, trades);

  // eslint-disable-next-line no-console
  console.log(JSON.stringify(
    {
      wallet: m.wallet,
      lookbackDays: cfg.SCAN_LOOKBACK_DAYS,
      tradeCount: m.tradeCount,
      closedTradeCount: m.closedTradeCount,
      realizedPnl: round(m.realizedPnl, 2),
      unrealizedPnl: round(m.unrealizedPnl, 2),
      totalPnl: round(m.totalPnl, 2),
      totalVolumeUsd: round(m.totalVolumeUsd, 0),
      roiPct: round(m.roiPct, 2),
      winRate: round(m.winRate, 3),
      avgHoldHours: round(m.avgHoldHours, 1),
      sharpe: round(m.sharpe, 3),
      recencyDays: round(m.recencyDays, 1),
      medianTradeUsd: round(m.medianTradeUsd, 0),
      openLotCount: m.openLots.length,
    },
    null,
    2,
  ));
}

function round(x: number, dp: number): number {
  if (!Number.isFinite(x)) return x;
  const f = Math.pow(10, dp);
  return Math.round(x * f) / f;
}

main().catch((err) => {
  logger.error({ err }, "analyze-wallet failed");
  process.exit(1);
});
