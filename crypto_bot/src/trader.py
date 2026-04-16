from __future__ import annotations

import logging
import time
from typing import Dict, Set

from .config import TradeConfig
from .exchange import Exchange
from .scanner import Gainer

log = logging.getLogger(__name__)


class Trader:
    """Opens short positions on gainer candidates, respecting
    cooldowns, max open positions, and dry-run mode."""

    def __init__(self, exchange: Exchange, cfg: TradeConfig, live: bool):
        self._ex = exchange
        self._cfg = cfg
        self._live = live
        self._last_entry_at: Dict[str, float] = {}

    def _open_short_symbols(self) -> Set[str]:
        open_symbols: Set[str] = set()
        for pos in self._ex.fetch_positions():
            contracts = float(pos.get("contracts") or 0)
            if contracts <= 0:
                continue
            side = (pos.get("side") or "").lower()
            if side == "short":
                open_symbols.add(pos["symbol"])
        return open_symbols

    def _on_cooldown(self, symbol: str, now: float) -> bool:
        last = self._last_entry_at.get(symbol)
        if last is None:
            return False
        return (now - last) < self._cfg.cooldown_seconds

    def _position_amount(self, symbol: str, price: float) -> float:
        notional = self._cfg.notional_usdt * self._cfg.leverage
        raw_amount = notional / price
        return self._ex.amount_to_precision(symbol, raw_amount)

    def try_enter(self, gainer: Gainer) -> None:
        now = time.time()
        if self._on_cooldown(gainer.symbol, now):
            log.debug("cooldown active, skip %s", gainer.symbol)
            return

        open_shorts = self._open_short_symbols()
        if gainer.symbol in open_shorts:
            log.debug("already short %s, skip", gainer.symbol)
            return
        if len(open_shorts) >= self._cfg.max_open_positions:
            log.info(
                "max_open_positions=%d reached, skip %s",
                self._cfg.max_open_positions,
                gainer.symbol,
            )
            return

        amount = self._position_amount(gainer.symbol, gainer.last_price)
        if amount <= 0:
            log.warning("computed amount<=0 for %s, skip", gainer.symbol)
            return

        tp_price = self._ex.price_to_precision(
            gainer.symbol,
            gainer.last_price * (1.0 - self._cfg.take_profit_pct / 100.0),
        )
        sl_price = self._ex.price_to_precision(
            gainer.symbol,
            gainer.last_price * (1.0 + self._cfg.stop_loss_pct / 100.0),
        )

        log.info(
            "SHORT %s: qty=%s @ ~%s (+%.1f%% 24h) TP=%s SL=%s live=%s",
            gainer.symbol,
            amount,
            gainer.last_price,
            gainer.change_pct,
            tp_price,
            sl_price,
            self._live,
        )

        if not self._live:
            self._last_entry_at[gainer.symbol] = now
            return

        self._ex.set_leverage(gainer.symbol, self._cfg.leverage)
        self._ex.create_short_market(gainer.symbol, amount)
        # Closing a short is a BUY. Both reduce-only triggers protect the
        # position even if the bot process dies.
        self._ex.create_reduce_only(
            gainer.symbol, "buy", amount, tp_price, "TAKE_PROFIT_MARKET"
        )
        self._ex.create_reduce_only(
            gainer.symbol, "buy", amount, sl_price, "STOP_MARKET"
        )
        self._last_entry_at[gainer.symbol] = now
