/**
 * Dump the latest persisted wallet_metrics table to CSV (no network calls).
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { logger } from "../src/logger.js";
import { getDb } from "../src/store/db.js";

async function main() {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT wallet, composite_score, roi_pct, win_rate, realized_pnl,
              total_volume_usd, trade_count, avg_hold_hours, sharpe,
              recency_days, median_trade_usd, computed_at
       FROM wallet_metrics
       WHERE composite_score IS NOT NULL
       ORDER BY composite_score DESC
       LIMIT 100`,
    )
    .all() as Array<Record<string, number | string>>;

  const header = Object.keys(rows[0] ?? {
    wallet: "",
    composite_score: 0,
    roi_pct: 0,
    win_rate: 0,
    realized_pnl: 0,
    total_volume_usd: 0,
    trade_count: 0,
    avg_hold_hours: 0,
    sharpe: 0,
    recency_days: 0,
    median_trade_usd: 0,
    computed_at: 0,
  });
  const csv = [header.join(","), ...rows.map((r) => header.map((h) => r[h] ?? "").join(","))].join("\n");
  const path = resolve("data/rankings.csv");
  writeFileSync(path, csv);
  logger.info({ path, count: rows.length }, "rankings exported");
}

main().catch((err) => {
  logger.error({ err }, "export-rankings failed");
  process.exit(1);
});
