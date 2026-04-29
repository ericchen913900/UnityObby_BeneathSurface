// Polymarket API response types. Fields are best-effort based on the public
// data-api / gamma / clob shapes; unused fields are omitted but extra fields
// are tolerated thanks to TS structural typing.

export interface LeaderboardEntry {
  proxyWallet: string;
  name?: string;
  pseudonym?: string;
  pnl: number;
  volume?: number;
  amount?: number;
}

export type LeaderboardWindow = "1d" | "7d" | "30d" | "all";

/** A single trade row from data-api/trades. */
export interface TradeRow {
  proxyWallet: string;
  conditionId: string;
  asset: string; // tokenID (ERC1155)
  side: "BUY" | "SELL";
  size: number; // # outcome tokens
  price: number; // 0..1
  timestamp: number; // unix seconds
  outcome?: string; // "Yes" | "No" | etc
  outcomeIndex?: number;
  title?: string;
  slug?: string;
}

/** Open position row from data-api/positions. */
export interface PositionRow {
  proxyWallet: string;
  conditionId: string;
  asset: string;
  size: number;
  avgPrice: number;
  currentValue?: number;
  cashPnl?: number;
  percentPnl?: number;
  outcome?: string;
  title?: string;
  slug?: string;
  endDate?: string;
}

/** Gamma market metadata. */
export interface GammaMarket {
  id: string;
  conditionId: string;
  question: string;
  slug: string;
  category?: string;
  endDate?: string;
  resolutionSource?: string;
  liquidity?: number;
  volume?: number;
  active?: boolean;
  closed?: boolean;
  archived?: boolean;
  /** JSON-string array of token ids, e.g. "[\"123...\", \"456...\"]" */
  clobTokenIds?: string;
  outcomes?: string;
  outcomePrices?: string;
  negRisk?: boolean;
}

/** clob.polymarket.com /book response. */
export interface OrderBook {
  market: string;
  asset_id: string;
  bids: { price: string; size: string }[];
  asks: { price: string; size: string }[];
  timestamp: string;
}

/** clob.polymarket.com /markets/{condition_id} response. */
export interface ClobMarket {
  condition_id: string;
  question_id: string;
  tokens: { token_id: string; outcome: string; price: number; winner?: boolean }[];
  minimum_order_size: string;
  minimum_tick_size: string; // e.g. "0.001" or "0.01"
  neg_risk: boolean;
  active: boolean;
  closed: boolean;
}
