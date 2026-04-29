import axios, { AxiosInstance } from "axios";
import axiosRetry from "axios-retry";
import { getConfig } from "../config.js";
import { logger } from "../logger.js";
import type { ClobMarket, OrderBook } from "./types.js";

let client: AxiosInstance | null = null;

function http(): AxiosInstance {
  if (client) return client;
  const cfg = getConfig();
  client = axios.create({
    baseURL: cfg.CLOB_HOST,
    timeout: 15_000,
    headers: { "User-Agent": "polymarket-bot/0.1" },
  });
  axiosRetry(client, { retries: 3, retryDelay: axiosRetry.exponentialDelay });
  return client;
}

export async function getMidpoint(tokenId: string): Promise<number | null> {
  try {
    const { data } = await http().get(`/midpoint`, { params: { token_id: tokenId } });
    const m = Number(data?.mid);
    return Number.isFinite(m) ? m : null;
  } catch (err) {
    logger.warn({ err, tokenId }, "getMidpoint failed");
    return null;
  }
}

export async function getOrderBook(tokenId: string): Promise<OrderBook | null> {
  try {
    const { data } = await http().get(`/book`, { params: { token_id: tokenId } });
    return data as OrderBook;
  } catch (err) {
    logger.warn({ err, tokenId }, "getOrderBook failed");
    return null;
  }
}

export async function getClobMarket(conditionId: string): Promise<ClobMarket | null> {
  try {
    const { data } = await http().get(`/markets/${conditionId}`);
    return data as ClobMarket;
  } catch (err) {
    logger.warn({ err, conditionId }, "getClobMarket failed");
    return null;
  }
}

/** Sum of size at top N levels of the book. */
export function bookDepth(book: OrderBook | null, side: "bid" | "ask", levels = 5): number {
  if (!book) return 0;
  const rows = side === "bid" ? book.bids : book.asks;
  return rows.slice(0, levels).reduce((acc, r) => acc + Number(r.size || 0), 0);
}

export function bestBidAsk(book: OrderBook | null): { bid: number | null; ask: number | null } {
  if (!book) return { bid: null, ask: null };
  const bid = book.bids.length > 0 ? Number(book.bids[0].price) : null;
  const ask = book.asks.length > 0 ? Number(book.asks[0].price) : null;
  return { bid, ask };
}
