# Polymarket Smart-Money Copy-Trading Bot

A TypeScript bot that analyzes the **top-performing Polymarket wallets over the last 90 days**, detects what they are buying right now, asks **Claude** to decide whether to follow the trade, and (optionally) places real orders on the Polymarket CLOB.

> ⚠️ This bot can move real money on Polygon. Read the safety section before flipping `LIVE_TRADING=true`.

## Pipeline

1. **Seed** — pull leaderboards for windows `1d / 7d / 30d / all` from `data-api.polymarket.com`, dedupe → ~300-500 candidate addresses.
2. **Scan** — for each candidate, fetch all trades in the last 90 days (paginated), cache to SQLite.
3. **Score** — compute realized + unrealized PnL via FIFO accounting, ROI, win rate, total volume, Sharpe-ish score, recency, category bias.
4. **Rank** — z-score normalize, weighted composite, take top K.
5. **Signal** — find positions opened by top-K in the last 48 h that still have ≥3-wallet consensus on the same outcome.
6. **Enrich** — pull market metadata (gamma) + orderbook depth/spread (clob).
7. **AI** — Claude (Sonnet 4.6) is given the signal + market context + portfolio + risk caps, and returns a structured decision via tool use.
8. **Risk guard** — validate per-trade cap, daily-loss cap, exposure cap, kill-switch.
9. **Execute** — `createAndPostOrder` on Polymarket CLOB, or dry-run log if `LIVE_TRADING=false`.

## Quick start

```bash
cd polymarket-bot
cp .env.example .env       # fill in ANTHROPIC_API_KEY at minimum
npm install
npm run typecheck
npm test                   # unit tests for PnL math, ranking, risk guards
```

### Read-only smoke tests (no key needed)

```bash
# Deep-dive a single wallet
npm run analyze -- 0x6af75d4e4aaf700450efbac3708cce1665810ff1

# Build the 90-day ranked candidate list
npm run scan

# Export top-K to CSV
npm run export
```

### Dry-run pipeline (decisions only, no orders)

```bash
npm run dry-run
```

### Live trading (after canary testing)

```bash
# 1. Fund a Polygon wallet with USDC
# 2. Put POLYGON_PRIVATE_KEY into .env
# 3. Start small:
LIVE_TRADING=true MAX_TRADE_USD=1 MIN_CONFIDENCE=0.95 npm run live

# 4. After confidence, run the loop:
LIVE_TRADING=true npm run loop
```

## Safety

- `LIVE_TRADING` defaults to `false`. The bot literally cannot place orders without the flag *and* a private key.
- `MAX_TRADE_USD` caps every single order.
- `MAX_DAILY_LOSS_USD` halts trading once realized loss for the UTC day is breached.
- `MAX_EXPOSURE_USD` caps total open notional.
- `MIN_CONFIDENCE` — Claude must rate the signal at or above this score to trade.
- `KILL_SWITCH_FILE` — `touch .kill` from another shell to immediately halt all execution. The next loop tick will detect it and skip without crashing.
- `.env`, the SQLite db, and `data/creds.json` are git-ignored.

## Layout

```
src/
  data/        # Polymarket data-api / gamma / clob read clients
  wallets/     # Candidate seed set + per-wallet scan + metric math
  analysis/    # Ranker, signal extractor, market enricher
  ai/          # Claude wrapper + decision tool-use
  trading/     # CLOB client, order builder, executor, risk guard
  strategy/    # Pipeline orchestrator
  store/       # SQLite schema + connection
scripts/       # One-off CLI utilities
tests/         # vitest unit tests
```

## Disclaimer

This is research code. Prediction markets are risky. There is no guarantee that "smart money" will keep being smart, or that this specific bot will profit. Use at your own risk. Start with `MAX_TRADE_USD=1`.
