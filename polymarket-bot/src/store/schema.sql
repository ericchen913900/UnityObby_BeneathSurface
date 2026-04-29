CREATE TABLE IF NOT EXISTS wallets (
  address TEXT PRIMARY KEY,
  name TEXT,
  first_seen INTEGER NOT NULL,
  last_scanned INTEGER
);

CREATE TABLE IF NOT EXISTS trades_cache (
  wallet TEXT NOT NULL,
  condition_id TEXT NOT NULL,
  asset TEXT NOT NULL,
  side TEXT NOT NULL,
  size REAL NOT NULL,
  price REAL NOT NULL,
  timestamp INTEGER NOT NULL,
  outcome TEXT,
  title TEXT,
  PRIMARY KEY (wallet, condition_id, asset, side, size, price, timestamp)
);
CREATE INDEX IF NOT EXISTS idx_trades_wallet_ts ON trades_cache(wallet, timestamp);

CREATE TABLE IF NOT EXISTS wallet_metrics (
  wallet TEXT PRIMARY KEY,
  computed_at INTEGER NOT NULL,
  realized_pnl REAL NOT NULL,
  unrealized_pnl REAL NOT NULL,
  total_pnl REAL NOT NULL,
  total_volume_usd REAL NOT NULL,
  roi_pct REAL NOT NULL,
  win_rate REAL NOT NULL,
  trade_count INTEGER NOT NULL,
  avg_hold_hours REAL NOT NULL,
  sharpe REAL NOT NULL,
  recency_days REAL NOT NULL,
  median_trade_usd REAL NOT NULL,
  composite_score REAL
);

CREATE TABLE IF NOT EXISTS signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  detected_at INTEGER NOT NULL,
  asset TEXT NOT NULL,
  condition_id TEXT NOT NULL,
  side TEXT NOT NULL,
  consensus_count INTEGER NOT NULL,
  total_size_usd REAL NOT NULL,
  wallets_json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  signal_id INTEGER NOT NULL,
  decided_at INTEGER NOT NULL,
  action TEXT NOT NULL,
  token_id TEXT,
  side TEXT,
  size_usd REAL,
  limit_price REAL,
  confidence REAL,
  rationale TEXT,
  raw_response TEXT,
  FOREIGN KEY (signal_id) REFERENCES signals(id)
);

CREATE TABLE IF NOT EXISTS our_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  decision_id INTEGER NOT NULL,
  placed_at INTEGER NOT NULL,
  status TEXT NOT NULL, -- 'dry' | 'live' | 'failed'
  clob_order_id TEXT,
  token_id TEXT NOT NULL,
  side TEXT NOT NULL,
  size REAL NOT NULL,
  price REAL NOT NULL,
  size_usd REAL NOT NULL,
  error TEXT,
  FOREIGN KEY (decision_id) REFERENCES ai_decisions(id)
);

CREATE TABLE IF NOT EXISTS our_fills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL,
  filled_at INTEGER NOT NULL,
  size REAL NOT NULL,
  price REAL NOT NULL,
  fee_usd REAL DEFAULT 0,
  FOREIGN KEY (order_id) REFERENCES our_orders(id)
);
