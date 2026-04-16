from __future__ import annotations

import argparse
import logging
import signal
import sys
import time
from pathlib import Path

import ccxt

from src.config import load_config
from src.exchange import Exchange
from src.scanner import scan_top_gainers
from src.trader import Trader


def _setup_logging(level: str) -> None:
    logging.basicConfig(
        level=getattr(logging, level.upper(), logging.INFO),
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )


_stop = False


def _handle_signal(signum, _frame):
    global _stop
    logging.getLogger(__name__).info("received signal %s, stopping", signum)
    _stop = True


def main() -> int:
    parser = argparse.ArgumentParser(description="Short-the-top-gainers bot")
    parser.add_argument(
        "--config",
        default=str(Path(__file__).parent / "config.yaml"),
        help="Path to config.yaml",
    )
    parser.add_argument("--log-level", default="INFO")
    parser.add_argument(
        "--once",
        action="store_true",
        help="Run a single scan and exit (useful for dry-run testing).",
    )
    args = parser.parse_args()

    _setup_logging(args.log_level)
    log = logging.getLogger("bot")

    cfg = load_config(args.config)
    log.info(
        "starting: live=%s testnet=%s interval=%ds min_gain=%.1f%% top_n=%d",
        cfg.env.live_trading,
        cfg.env.use_testnet,
        cfg.scan.interval_seconds,
        cfg.scan.min_gain_pct,
        cfg.scan.top_n,
    )
    if cfg.env.live_trading and not (cfg.env.api_key and cfg.env.api_secret):
        log.error("LIVE_TRADING=true but API keys are not set; aborting.")
        return 2

    exchange = Exchange(cfg.env)
    exchange.load_markets()
    trader = Trader(exchange, cfg.trade, live=cfg.env.live_trading)

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    while not _stop:
        try:
            tickers = exchange.fetch_tickers()
            markets = exchange.load_markets()
            candidates = scan_top_gainers(tickers, markets, cfg.scan)
            for g in candidates:
                if _stop:
                    break
                trader.try_enter(g)
        except ccxt.NetworkError as e:
            log.warning("network error: %s", e)
        except ccxt.ExchangeError as e:
            log.error("exchange error: %s", e)
        except Exception:
            log.exception("unexpected error in scan loop")

        if args.once:
            break

        # Sleep in small slices so SIGINT is responsive.
        slept = 0
        while slept < cfg.scan.interval_seconds and not _stop:
            time.sleep(1)
            slept += 1

    log.info("bye")
    return 0


if __name__ == "__main__":
    sys.exit(main())
