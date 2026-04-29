import axios, { AxiosInstance } from "axios";
import axiosRetry from "axios-retry";
import { getConfig } from "../config.js";
import { logger } from "../logger.js";
import type { LeaderboardEntry, LeaderboardWindow, PositionRow, TradeRow } from "./types.js";

let client: AxiosInstance | null = null;

function http(): AxiosInstance {
  if (client) return client;
  const cfg = getConfig();
  client = axios.create({
    baseURL: cfg.DATA_API_HOST,
    timeout: 20_000,
    headers: { "User-Agent": "polymarket-bot/0.1" },
  });
  axiosRetry(client, {
    retries: 3,
    retryDelay: axiosRetry.exponentialDelay,
    retryCondition: (e) =>
      axiosRetry.isNetworkOrIdempotentRequestError(e) || e.response?.status === 429,
  });
  return client;
}

/**
 * Fetch the leaderboard for a given window.
 * Polymarket's leaderboard endpoints accept window {1d, 7d, 30d, all} and a
 * sort field (volume / profit). We use profit by default, since we want
 * winners.
 */
export async function getLeaderboard(
  window: LeaderboardWindow,
  limit = 200,
  sort: "profit" | "volume" = "profit",
): Promise<LeaderboardEntry[]> {
  try {
    const { data } = await http().get(`/leaderboard`, {
      params: { window, limit, sort },
    });
    if (!Array.isArray(data)) {
      logger.warn({ window, type: typeof data }, "leaderboard response not an array");
      return [];
    }
    return data as LeaderboardEntry[];
  } catch (err) {
    logger.error({ err, window }, "getLeaderboard failed");
    return [];
  }
}

/**
 * Fetch trades for a given user, paginated by offset until `untilTimestamp`
 * (unix seconds) is crossed or no more pages are returned.
 */
export async function getTradesByUser(
  proxyWallet: string,
  untilTimestamp: number,
  pageSize = 500,
): Promise<TradeRow[]> {
  const all: TradeRow[] = [];
  let offset = 0;
  // Hard cap to avoid runaway loops on a misbehaving wallet
  const MAX_PAGES = 40;
  for (let page = 0; page < MAX_PAGES; page++) {
    let rows: TradeRow[];
    try {
      const { data } = await http().get(`/trades`, {
        params: { user: proxyWallet, limit: pageSize, offset },
      });
      rows = Array.isArray(data) ? (data as TradeRow[]) : [];
    } catch (err) {
      logger.warn({ err, proxyWallet, offset }, "getTradesByUser page failed");
      break;
    }
    if (rows.length === 0) break;
    for (const r of rows) {
      if (r.timestamp >= untilTimestamp) all.push(r);
    }
    const oldest = rows[rows.length - 1]?.timestamp ?? 0;
    if (oldest < untilTimestamp) break;
    offset += rows.length;
    // Light throttle to be polite to the public API
    await new Promise((r) => setTimeout(r, 100));
  }
  return all;
}

export async function getPositions(proxyWallet: string): Promise<PositionRow[]> {
  try {
    const { data } = await http().get(`/positions`, {
      params: { user: proxyWallet, sizeThreshold: 0.1 },
    });
    return Array.isArray(data) ? (data as PositionRow[]) : [];
  } catch (err) {
    logger.warn({ err, proxyWallet }, "getPositions failed");
    return [];
  }
}
