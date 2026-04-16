from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import List

import yaml
from dotenv import load_dotenv


@dataclass(frozen=True)
class ScanConfig:
    interval_seconds: int
    min_quote_volume_usdt: float
    min_gain_pct: float
    max_gain_pct: float
    top_n: int
    quote: str
    blacklist: List[str]


@dataclass(frozen=True)
class TradeConfig:
    leverage: int
    notional_usdt: float
    max_open_positions: int
    take_profit_pct: float
    stop_loss_pct: float
    cooldown_seconds: int
    order_type: str


@dataclass(frozen=True)
class EnvConfig:
    api_key: str
    api_secret: str
    live_trading: bool
    use_testnet: bool


@dataclass(frozen=True)
class AppConfig:
    scan: ScanConfig
    trade: TradeConfig
    env: EnvConfig


def _as_float(value) -> float:
    # Support YAML values like "20_000_000" written as strings.
    if isinstance(value, str):
        return float(value.replace("_", ""))
    return float(value)


def _bool_env(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def load_config(config_path: Path | str = "config.yaml") -> AppConfig:
    load_dotenv()

    with open(config_path, "r", encoding="utf-8") as f:
        raw = yaml.safe_load(f)

    scan_raw = raw["scan"]
    trade_raw = raw["trade"]

    scan = ScanConfig(
        interval_seconds=int(scan_raw["interval_seconds"]),
        min_quote_volume_usdt=_as_float(scan_raw["min_quote_volume_usdt"]),
        min_gain_pct=_as_float(scan_raw["min_gain_pct"]),
        max_gain_pct=_as_float(scan_raw["max_gain_pct"]),
        top_n=int(scan_raw["top_n"]),
        quote=str(scan_raw["quote"]).upper(),
        blacklist=[str(s).upper() for s in scan_raw.get("blacklist", [])],
    )

    trade = TradeConfig(
        leverage=int(trade_raw["leverage"]),
        notional_usdt=_as_float(trade_raw["notional_usdt"]),
        max_open_positions=int(trade_raw["max_open_positions"]),
        take_profit_pct=_as_float(trade_raw["take_profit_pct"]),
        stop_loss_pct=_as_float(trade_raw["stop_loss_pct"]),
        cooldown_seconds=int(trade_raw["cooldown_seconds"]),
        order_type=str(trade_raw["order_type"]).lower(),
    )

    env = EnvConfig(
        api_key=os.getenv("BINANCE_API_KEY", ""),
        api_secret=os.getenv("BINANCE_API_SECRET", ""),
        live_trading=_bool_env("LIVE_TRADING", False),
        use_testnet=_bool_env("USE_TESTNET", True),
    )

    return AppConfig(scan=scan, trade=trade, env=env)
