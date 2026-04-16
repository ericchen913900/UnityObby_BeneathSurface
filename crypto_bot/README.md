# crypto_bot — Short-the-Top-Gainers

A small Python bot that periodically scans Binance USDT-M perpetuals,
ranks them by 24h % change, and opens short positions on the biggest
overextended movers with reduce-only take-profit and stop-loss triggers.

> **Warning.** Shorting crypto is high risk. A trending coin can keep
> running against you for hours. Read the code, test on the Binance
> Futures testnet, and only flip `LIVE_TRADING=true` when you understand
> the strategy and have set sane position sizes in `config.yaml`.

## Layout

```
crypto_bot/
├── main.py           # entry point + scan loop
├── config.yaml       # strategy / risk parameters
├── .env.example      # secrets template (copy to .env)
├── requirements.txt
└── src/
    ├── config.py     # loads .env + config.yaml into dataclasses
    ├── exchange.py   # ccxt.binanceusdm wrapper
    ├── scanner.py    # filters + ranks 24h gainers
    └── trader.py     # opens shorts, attaches TP/SL, tracks cooldown
```

## Install

```bash
cd crypto_bot
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env   # then edit .env
```

## Dry run (no orders sent)

With `LIVE_TRADING=false` (the default), the bot fetches real market
data and logs the orders it *would* place, but does not hit the trading
endpoint. Good for validating the strategy.

```bash
python main.py --once            # single scan, then exit
python main.py                   # loop forever at interval_seconds
```

## Testnet

Create keys at https://testnet.binancefuture.com/, put them in `.env`,
and leave `USE_TESTNET=true`. Then set `LIVE_TRADING=true` to actually
send orders against the testnet.

## Live trading

Only after you're happy with testnet behavior:

```
USE_TESTNET=false
LIVE_TRADING=true
```

## Strategy

Each scan (default every 60s):

1. Fetch all tickers for USDT-M linear perpetuals.
2. Drop symbols with < `min_quote_volume_usdt` volume or outside the
   `[min_gain_pct, max_gain_pct]` band, plus anything on the blacklist.
3. Sort by 24h % gain and take the top `top_n`.
4. For each candidate, skip if already short, in cooldown, or if the
   max open positions cap is hit.
5. Otherwise open a market short sized to
   `notional_usdt * leverage / price`, then attach reduce-only
   TAKE_PROFIT_MARKET and STOP_MARKET triggers at
   `take_profit_pct` / `stop_loss_pct` from entry.

TP/SL are server-side reduce-only triggers, so they survive the bot
crashing. They do not survive you manually editing the position.

## Tuning

All knobs live in `config.yaml`. Start conservative:

- `notional_usdt: 50`, `leverage: 3`, `max_open_positions: 3`
- `min_gain_pct: 15`, `max_gain_pct: 80`
- `stop_loss_pct` should be wider than `take_profit_pct` only if you
  have a reason; the default 6 / 4 gives a 1.5 R:R miss-to-hit ratio.

## Known limitations

- Spot-listed tokens that are not on USDT-M futures cannot be shorted
  and are silently skipped.
- One-way vs hedge mode: the bot assumes one-way mode (`SELL` opens a
  short). If your account is in hedge mode, add `positionSide=SHORT`
  to the `params` in `exchange.create_short_market`.
- No re-entry logic on partial fills; a rejected order just logs and
  the next scan will retry.
