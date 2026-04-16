from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Dict, List

from .config import ScanConfig

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Gainer:
    symbol: str        # ccxt unified symbol, e.g. "DOGE/USDT:USDT"
    last_price: float
    change_pct: float  # 24h percentage change
    quote_volume: float


def _is_linear_usdt_perp(market: dict, quote: str) -> bool:
    if not market.get("swap") and not market.get("future"):
        return False
    if not market.get("linear"):
        return False
    if market.get("quote") != quote:
        return False
    if not market.get("active", True):
        return False
    return True


def scan_top_gainers(
    tickers: Dict[str, dict],
    markets: Dict[str, dict],
    cfg: ScanConfig,
) -> List[Gainer]:
    """Rank USDT-M perpetuals by 24h % gain and return the top candidates
    that pass volume / gain / blacklist filters."""
    results: List[Gainer] = []

    for symbol, ticker in tickers.items():
        market = markets.get(symbol)
        if market is None or not _is_linear_usdt_perp(market, cfg.quote):
            continue

        # Normalize "BTC/USDT:USDT" to the exchange id "BTCUSDT" for blacklist.
        exchange_id = (market.get("id") or "").upper()
        if exchange_id in cfg.blacklist:
            continue

        change = ticker.get("percentage")
        last = ticker.get("last")
        qvol = ticker.get("quoteVolume")
        if change is None or last is None or qvol is None:
            continue

        if qvol < cfg.min_quote_volume_usdt:
            continue
        if change < cfg.min_gain_pct or change > cfg.max_gain_pct:
            continue

        results.append(
            Gainer(
                symbol=symbol,
                last_price=float(last),
                change_pct=float(change),
                quote_volume=float(qvol),
            )
        )

    results.sort(key=lambda g: g.change_pct, reverse=True)
    top = results[: cfg.top_n]
    if top:
        log.info(
            "Top gainers: %s",
            ", ".join(f"{g.symbol}(+{g.change_pct:.1f}%)" for g in top),
        )
    return top
