import axios, { AxiosInstance } from "axios";
import axiosRetry from "axios-retry";
import { getConfig } from "../config.js";
import { logger } from "../logger.js";
import type { GammaMarket } from "./types.js";

let client: AxiosInstance | null = null;

function http(): AxiosInstance {
  if (client) return client;
  const cfg = getConfig();
  client = axios.create({
    baseURL: cfg.GAMMA_API_HOST,
    timeout: 15_000,
    headers: { "User-Agent": "polymarket-bot/0.1" },
  });
  axiosRetry(client, { retries: 3, retryDelay: axiosRetry.exponentialDelay });
  return client;
}

export async function getMarketByConditionId(conditionId: string): Promise<GammaMarket | null> {
  try {
    const { data } = await http().get(`/markets`, {
      params: { condition_ids: conditionId, limit: 1 },
    });
    const arr = Array.isArray(data) ? data : [];
    return (arr[0] as GammaMarket) ?? null;
  } catch (err) {
    logger.warn({ err, conditionId }, "getMarketByConditionId failed");
    return null;
  }
}

/** Resolve clobTokenIds JSON-encoded array to a string array. */
export function parseClobTokenIds(raw: string | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}
