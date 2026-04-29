import { getTradesByUser } from "../data/dataApi.js";
import type { TradeRow } from "../data/types.js";
import { getDb } from "../store/db.js";
import { logger } from "../logger.js";

export interface ScanResult {
  wallet: string;
  trades: TradeRow[];
  cached: boolean;
}

/**
 * Fetch trades for `wallet` covering at least the last `lookbackDays`.
 * Caches to SQLite. If the cache already covers the lookback window, returns
 * the cached rows without hitting the network.
 */
export async function scanWallet(wallet: string, lookbackDays: number): Promise<ScanResult> {
  const db = getDb();
  const lower = wallet.toLowerCase();
  const cutoff = Math.floor(Date.now() / 1000) - lookbackDays * 86400;

  const lastScannedRow = db
    .prepare(`SELECT last_scanned FROM wallets WHERE address = ?`)
    .get(lower) as { last_scanned: number | null } | undefined;
  const lastScanned = lastScannedRow?.last_scanned ?? 0;
  const FRESH_SECONDS = 6 * 3600;
  const fresh = lastScanned > 0 && Date.now() / 1000 - lastScanned < FRESH_SECONDS;

  if (fresh) {
    const cached = db
      .prepare(
        `SELECT wallet as proxyWallet, condition_id as conditionId, asset, side, size, price, timestamp, outcome, title
         FROM trades_cache WHERE wallet = ? AND timestamp >= ? ORDER BY timestamp DESC`,
      )
      .all(lower, cutoff) as TradeRow[];
    return { wallet: lower, trades: cached, cached: true };
  }

  const trades = await getTradesByUser(lower, cutoff);
  logger.debug({ wallet: lower, fetched: trades.length }, "scanned wallet");

  const insert = db.prepare(
    `INSERT OR IGNORE INTO trades_cache
     (wallet, condition_id, asset, side, size, price, timestamp, outcome, title)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  const upsertWallet = db.prepare(
    `INSERT INTO wallets (address, name, first_seen, last_scanned)
     VALUES (?, NULL, ?, ?)
     ON CONFLICT(address) DO UPDATE SET last_scanned = excluded.last_scanned`,
  );
  const now = Math.floor(Date.now() / 1000);
  const tx = db.transaction(() => {
    upsertWallet.run(lower, now, now);
    for (const t of trades) {
      insert.run(
        lower,
        t.conditionId,
        t.asset,
        t.side,
        t.size,
        t.price,
        t.timestamp,
        t.outcome ?? null,
        t.title ?? null,
      );
    }
  });
  tx();

  return { wallet: lower, trades, cached: false };
}
