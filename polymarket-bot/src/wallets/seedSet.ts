import { getLeaderboard } from "../data/dataApi.js";
import type { LeaderboardEntry, LeaderboardWindow } from "../data/types.js";
import { logger } from "../logger.js";

const WINDOWS: LeaderboardWindow[] = ["1d", "7d", "30d", "all"];

/**
 * Build a deduplicated candidate set by merging leaderboards from every
 * supported window. Returns roughly 200-800 unique addresses depending on
 * overlap.
 *
 * 90-day note: the leaderboard endpoint does not have a native 90d window.
 * This function only produces the candidate seed set; the true 90-day PnL
 * is recomputed downstream in `walletScanner` + `metrics`.
 */
export async function buildCandidateSet(perWindowLimit = 200): Promise<LeaderboardEntry[]> {
  const seen = new Map<string, LeaderboardEntry>();
  for (const w of WINDOWS) {
    const rows = await getLeaderboard(w, perWindowLimit, "profit");
    logger.info({ window: w, count: rows.length }, "leaderboard fetched");
    for (const r of rows) {
      const key = r.proxyWallet?.toLowerCase();
      if (!key) continue;
      if (!seen.has(key)) seen.set(key, { ...r, proxyWallet: key });
    }
  }
  const merged = Array.from(seen.values());
  logger.info({ uniqueCandidates: merged.length }, "candidate set built");
  return merged;
}
