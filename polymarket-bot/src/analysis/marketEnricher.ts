import { bestBidAsk, bookDepth, getClobMarket, getOrderBook } from "../data/clobReadApi.js";
import { getMarketByConditionId } from "../data/gammaApi.js";
import type { ClobMarket, GammaMarket, OrderBook } from "../data/types.js";
import { logger } from "../logger.js";
import type { CopySignal } from "./signalExtractor.js";

export interface EnrichedSignal extends CopySignal {
  market: GammaMarket | null;
  clobMarket: ClobMarket | null;
  book: OrderBook | null;
  bestBid: number | null;
  bestAsk: number | null;
  spread: number | null;
  depthBidUsd: number;
  depthAskUsd: number;
  tickSize: string;
  negRisk: boolean;
  liquidityOk: boolean;
}

export interface EnrichOpts {
  maxSpread?: number;
  minDepthUsd?: number;
}

export async function enrichSignal(
  signal: CopySignal,
  opts: EnrichOpts = {},
): Promise<EnrichedSignal> {
  const maxSpread = opts.maxSpread ?? 0.02;
  const minDepth = opts.minDepthUsd ?? 500;

  const [market, clobMarket, book] = await Promise.all([
    getMarketByConditionId(signal.conditionId),
    getClobMarket(signal.conditionId),
    getOrderBook(signal.asset),
  ]);

  const { bid, ask } = bestBidAsk(book);
  const spread = bid != null && ask != null ? ask - bid : null;
  const depthBidUsd = bid != null ? bookDepth(book, "bid", 5) * bid : 0;
  const depthAskUsd = ask != null ? bookDepth(book, "ask", 5) * ask : 0;
  const tickSize = clobMarket?.minimum_tick_size ?? "0.01";
  const negRisk = clobMarket?.neg_risk ?? false;
  const liquidityOk =
    spread != null && spread <= maxSpread && Math.min(depthBidUsd, depthAskUsd) >= minDepth;

  if (!liquidityOk) {
    logger.debug({ asset: signal.asset, spread, depthBidUsd, depthAskUsd }, "signal illiquid");
  }

  return {
    ...signal,
    market,
    clobMarket,
    book,
    bestBid: bid,
    bestAsk: ask,
    spread,
    depthBidUsd,
    depthAskUsd,
    tickSize,
    negRisk,
    liquidityOk,
  };
}
