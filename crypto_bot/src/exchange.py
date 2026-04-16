from __future__ import annotations

import logging
from typing import Dict, List, Optional

import ccxt

from .config import EnvConfig

log = logging.getLogger(__name__)


class Exchange:
    """Thin wrapper around ccxt.binanceusdm for the shorting bot.

    All methods return native ccxt structures (dicts). The wrapper only
    handles auth, market loading, and symbol formatting.
    """

    def __init__(self, env: EnvConfig):
        self._env = env
        self._client = ccxt.binanceusdm(
            {
                "apiKey": env.api_key or None,
                "secret": env.api_secret or None,
                "enableRateLimit": True,
                "options": {"defaultType": "future"},
            }
        )
        if env.use_testnet:
            self._client.set_sandbox_mode(True)
        self._markets: Dict[str, dict] = {}

    def load_markets(self) -> Dict[str, dict]:
        self._markets = self._client.load_markets()
        return self._markets

    def fetch_tickers(self) -> Dict[str, dict]:
        return self._client.fetch_tickers()

    def fetch_positions(self) -> List[dict]:
        try:
            return self._client.fetch_positions() or []
        except ccxt.NotSupported:
            return []

    def fetch_balance_usdt(self) -> float:
        bal = self._client.fetch_balance()
        usdt = bal.get("USDT") or bal.get("total", {}).get("USDT")
        if isinstance(usdt, dict):
            return float(usdt.get("free", 0) or 0)
        return float(usdt or 0)

    def set_leverage(self, symbol: str, leverage: int) -> None:
        try:
            self._client.set_leverage(leverage, symbol)
        except ccxt.BaseError as e:
            # Non-fatal: some symbols may reject leverage changes with open orders.
            log.warning("set_leverage(%s, %s) failed: %s", symbol, leverage, e)

    def create_short_market(self, symbol: str, amount: float) -> dict:
        # On USDT-M futures, a short is a SELL that opens a negative position
        # (one-way mode) or a SELL with positionSide=SHORT (hedge mode).
        return self._client.create_order(
            symbol=symbol, type="market", side="sell", amount=amount
        )

    def create_reduce_only(
        self,
        symbol: str,
        side: str,
        amount: float,
        stop_price: float,
        order_type: str,
    ) -> Optional[dict]:
        """Place a reduce-only TP or SL trigger for an existing short.

        order_type: "TAKE_PROFIT_MARKET" or "STOP_MARKET".
        side: always "buy" for closing a short.
        """
        params = {
            "reduceOnly": True,
            "stopPrice": stop_price,
            "workingType": "MARK_PRICE",
        }
        try:
            return self._client.create_order(
                symbol=symbol,
                type=order_type,
                side=side,
                amount=amount,
                params=params,
            )
        except ccxt.BaseError as e:
            log.warning("reduce-only %s on %s failed: %s", order_type, symbol, e)
            return None

    def amount_to_precision(self, symbol: str, amount: float) -> float:
        return float(self._client.amount_to_precision(symbol, amount))

    def price_to_precision(self, symbol: str, price: float) -> float:
        return float(self._client.price_to_precision(symbol, price))

    def market(self, symbol: str) -> dict:
        if not self._markets:
            self.load_markets()
        return self._markets[symbol]
