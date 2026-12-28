# Reza Trader API backend; deployment syntax checked by CI.

import os
import time
from datetime import datetime, timedelta, timezone
from math import isfinite
import requests
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from backend.strategy_engine import walk_forward, strategy_signal
from backend.market_intelligence import build_intelligence, calendar as economic_calendar, technical as market_technical

app = FastAPI(title="Reza Trader API", version="2.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

NOBITEX = "https://apiv2.nobitex.ir"
TWELVE = "https://api.twelvedata.com"
TWELVEDATA_API_KEY = os.getenv("TWELVEDATA_API_KEY", "").strip()

# Major crypto pairs supported through Nobitex USDT markets.
CRYPTO_ALIASES = {
    "BTCUSD": "BTCUSDT",
    "ETHUSD": "ETHUSDT",
    "BNBUSD": "BNBUSDT",
    "SOLUSD": "SOLUSDT",
    "XRPUSD": "XRPUSDT",
    "DOGEUSD": "DOGEUSDT",
    "LTCUSD": "LTCUSDT",
    "TONUSD": "TONUSDT",
}

# Prioritize gold and the most-used major pairs so the first refresh is useful.
FOREX_SYMBOLS = {
    "XAUUSD": "XAU/USD",
    "EURUSD": "EUR/USD",
    "GBPUSD": "GBP/USD",
    "USDJPY": "USD/JPY",
    "AUDUSD": "AUD/USD",
    "USDCAD": "USD/CAD",
    "USDCHF": "USD/CHF",
    "NZDUSD": "NZD/USD",
    "EURGBP": "EUR/GBP",
    "EURJPY": "EUR/JPY",
    "EURCHF": "EUR/CHF",
    "EURAUD": "EUR/AUD",
    "EURCAD": "EUR/CAD",
    "EURNZD": "EUR/NZD",
    "GBPJPY": "GBP/JPY",
    "GBPCHF": "GBP/CHF",
    "GBPAUD": "GBP/AUD",
    "GBPCAD": "GBP/CAD",
    "GBPNZD": "GBP/NZD",
    "AUDJPY": "AUD/JPY",
    "AUDCAD": "AUD/CAD",
    "AUDCHF": "AUD/CHF",
    "AUDNZD": "AUD/NZD",
    "CADJPY": "CAD/JPY",
    "CHFJPY": "CHF/JPY",
    "NZDJPY": "NZD/JPY",
    "NZDCAD": "NZD/CAD",
    "NZDCHF": "NZD/CHF",
}

CACHE = {}
CACHE_SECONDS = 15

# Keep core trading pairs fresh while reserving API credits for candle research.
# Approximate Basic-plan budget: 4 core pairs/15m + 4 secondary pairs/hour = 480 credits/day.
FOREX_CORE_SYMBOLS = ("XAUUSD", "EURUSD", "GBPUSD", "USDJPY")
# Keep gold more responsive while preserving a conservative provider-credit budget.
FOREX_GOLD_REFRESH_SECONDS = 300
FOREX_MAJOR_REFRESH_SECONDS = 1800
FOREX_STALE_MULTIPLIER = 2
FOREX_ROTATION_BATCH_SIZE = 4
FOREX_ROTATION_REFRESH_SECONDS = 3600
FOREX_PRICE_CACHE = {}
FOREX_ROTATION_INDEX = 0
FOREX_GOLD_NEXT_REFRESH = 0
FOREX_MAJOR_NEXT_REFRESH = 0
FOREX_ROTATION_NEXT_REFRESH = 0


def get_json(url, params=None):
    try:
        response = requests.get(
            url,
            params=params,
            timeout=12,
            headers={"User-Agent": "RezaTrader/3.0"}
        )
        response.raise_for_status()
        try:
            return response.json()
        except ValueError as exc:
            raise HTTPException(
                status_code=503,
                detail="Market provider returned invalid JSON."
            ) from exc
    except requests.RequestException as exc:
        # Never echo provider request URLs: they may contain API credentials.
        raise HTTPException(
            status_code=503,
            detail="Market provider temporarily unavailable."
        ) from exc


def cached(key, loader, seconds=CACHE_SECONDS):
    now = time.time()
    item = CACHE.get(key)

    if item and now - item["time"] < seconds:
        return item["data"]

    data = loader()
    CACHE[key] = {"time": now, "data": data}
    return data


def nobitex_stats():
    data = cached(
        "nobitex_stats",
        lambda: get_json(NOBITEX + "/market/stats"),
        20
    )

    if data.get("status") != "ok":
        raise HTTPException(
            status_code=503,
            detail="Nobitex market statistics unavailable."
        )

    return data.get("stats", {})


def nobitex_quote(market):
    market = market.upper()

    def load():
        data = get_json(NOBITEX + "/v3/orderbook/" + market)

        if data.get("status") != "ok":
            raise HTTPException(
                status_code=503,
                detail="Nobitex market unavailable: " + market
            )

        price = data.get("lastTradePrice")

        if price is None or float(price) <= 0:
            raise HTTPException(
                status_code=503,
                detail="No valid last trade price for " + market
            )

        updated = data.get("lastUpdate")
        updated = int(updated) // 1000 if updated else None

        stats = nobitex_stats()
        stat = stats.get(market.lower(), {})
        if not stat:
            stat = stats.get(market, {})

        return {
            "market": market,
            "price": float(price),
            "change_pct": (
                float(stat["dayChange"])
                if stat.get("dayChange") is not None else None
            ),
            "source": "Nobitex",
            "quote_currency": "USDT",
            "updated_at": updated,
            "age_seconds": (
                max(0, int(time.time()) - updated)
                if updated else None
            ),
            "warning": "USDT quote. It may differ slightly from USD."
        }

    return cached("quote_" + market, load, 10)


def crypto_catalog():
    stats = nobitex_stats()
    markets = []

    for key, item in stats.items():
        pair = str(key).upper().replace("-", "")

        if not pair.endswith("USDT"):
            continue

        base = pair[:-4]
        if not base or not isinstance(item, dict):
            continue

        latest = item.get("latest")
        if latest is None:
            continue

        try:
            price = float(latest)
        except (TypeError, ValueError):
            continue

        if price <= 0:
            continue

        change = item.get("dayChange")
        try:
            change = float(change) if change is not None else None
        except (TypeError, ValueError):
            change = None

        markets.append({
            "symbol": pair,
            "market": pair,
            "base": base,
            "price": price,
            "change_pct": change,
            "source": "Nobitex",
            "quote_currency": "USDT",
            "status": "available"
        })

    markets.sort(key=lambda x: x["symbol"])
    return markets


def quote(symbol):
    symbol = symbol.upper().replace("/", "")

    market = CRYPTO_ALIASES.get(symbol, symbol)

    if market.endswith("USDT"):
        item = dict(nobitex_quote(market))
        item["symbol"] = symbol
        return item

    if symbol in FOREX_SYMBOLS:
        if not TWELVEDATA_API_KEY:
            raise HTTPException(
                status_code=503,
                detail="Forex and gold require a Twelve Data API key."
            )

        data = get_json(
            TWELVE + "/price",
            {
                "symbol": FOREX_SYMBOLS[symbol],
                "apikey": TWELVEDATA_API_KEY
            }
        )

        try:
            price = float(data.get("price"))
        except (TypeError, ValueError):
            raise HTTPException(
                status_code=503,
                detail=data.get("message", "Price unavailable")
            )

        if price <= 0:
            raise HTTPException(status_code=503, detail="Invalid market price.")

        return {
            "symbol": symbol,
            "price": price,
            "change_pct": None,
            "source": "Twelve Data",
            "quote_currency": "USD"
        }

    raise HTTPException(status_code=404, detail="Unsupported symbol")


def closed_candles(candles, interval, now=None):
    """Drop the currently forming intraday candle; timestamps are requested in UTC."""
    seconds = {
        "1min": 60, "5min": 300, "15min": 900,
        "30min": 1800, "1h": 3600, "4h": 14400
    }.get(interval)
    if not seconds or not candles:
        return candles
    now = now or datetime.now(timezone.utc)
    try:
        stamp = datetime.fromisoformat(str(candles[-1]["datetime"]).replace(" ", "T"))
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=timezone.utc)
        else:
            stamp = stamp.astimezone(timezone.utc)
        if stamp + timedelta(seconds=seconds) > now:
            return candles[:-1]
    except (TypeError, ValueError):
        # If timestamp parsing fails, do not silently claim the bar is closed.
        return candles[:-1]
    return candles


def get_candles(symbol, interval="15min", outputsize=100):
    symbol = symbol.upper().replace("/", "")
    allowed_intervals = {"1min", "5min", "15min", "30min", "1h", "4h", "1day"}
    if interval not in allowed_intervals:
        raise HTTPException(status_code=400, detail="Unsupported candle interval.")
    try:
        outputsize = int(outputsize)
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid candle count.")
    outputsize = max(55, min(outputsize, 5000))

    if symbol in FOREX_SYMBOLS:
        provider_symbol = FOREX_SYMBOLS[symbol]
    else:
        crypto_symbol = CRYPTO_ALIASES.get(symbol, symbol)
        if crypto_symbol.endswith("USDT"):
            provider_symbol = crypto_symbol[:-4] + "/USD"
        else:
            raise HTTPException(status_code=404, detail="Unsupported symbol")

    if not TWELVEDATA_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Candle feed needs a Twelve Data API key."
        )

    cache_key = f"candles:{provider_symbol}:{interval}:{outputsize}"
    data = cached(
        cache_key,
        lambda: get_json(
            TWELVE + "/time_series",
            {
                "symbol": provider_symbol,
                "interval": interval,
                "outputsize": outputsize,
                "apikey": TWELVEDATA_API_KEY,
                "format": "JSON",
                **({"timezone": "UTC"} if interval != "1day" else {})
            }
        ),
        60
    )

    if "values" not in data:
        raise HTTPException(
            status_code=503,
            detail=data.get("message", "Candle data unavailable")
        )

    candles = []

    for item in reversed(data["values"]):
        try:
            candles.append({
                "datetime": item["datetime"],
                "open": float(item["open"]),
                "high": float(item["high"]),
                "low": float(item["low"]),
                "close": float(item["close"]),
                "volume": float(item.get("volume") or 0)
            })
        except (KeyError, TypeError, ValueError):
            continue

    candles = closed_candles(candles, interval)

    if len(candles) < 55:
        raise HTTPException(
            status_code=503,
            detail="Not enough candles for analysis."
        )

    return candles


def ema(values, period):
    if len(values) < period:
        return None

    multiplier = 2 / (period + 1)
    result = sum(values[:period]) / period

    for value in values[period:]:
        result = value * multiplier + result * (1 - multiplier)

    return result


def rsi(values, period=14):
    if len(values) < period + 1:
        return None

    changes = [
        values[i] - values[i - 1]
        for i in range(1, len(values))
    ]

    gains = [max(x, 0) for x in changes[-period:]]
    losses = [max(-x, 0) for x in changes[-period:]]

    avg_gain = sum(gains) / period
    avg_loss = sum(losses) / period

    if avg_loss == 0 and avg_gain == 0:
        return 50.0
    if avg_loss == 0:
        return 100.0

    rs = avg_gain / avg_loss
    return 100 - (100 / (1 + rs))


def atr(candles, period=14):
    if len(candles) < period + 1:
        return None

    ranges = []

    for i in range(1, len(candles)):
        current = candles[i]
        previous = candles[i - 1]["close"]

        ranges.append(max(
            current["high"] - current["low"],
            abs(current["high"] - previous),
            abs(current["low"] - previous)
        ))

    return sum(ranges[-period:]) / period


def analyze(symbol, interval):
    candles = get_candles(symbol, interval, 120)
    closes = [c["close"] for c in candles]

    e20 = ema(closes, 20)
    e50 = ema(closes, 50)
    r14 = rsi(closes)
    a14 = atr(candles)
    last = closes[-1]

    score = 50
    reasons = []

    if e20 > e50:
        score += 20
        reasons.append("EMA20 above EMA50")
    else:
        score -= 20
        reasons.append("EMA20 below EMA50")

    if last > e20:
        score += 15
        reasons.append("Price above EMA20")
    else:
        score -= 15
        reasons.append("Price below EMA20")

    if r14 is not None:
        if 50 < r14 < 70:
            score += 10
            reasons.append("RSI bullish")
        elif 30 < r14 < 50:
            score -= 10
            reasons.append("RSI bearish")
        elif r14 >= 70:
            reasons.append("RSI overbought")
        elif r14 <= 30:
            reasons.append("RSI oversold")

    score = max(0, min(100, score))
    direction = "BUY" if score >= 75 else "SELL" if score <= 25 else "WAIT"

    return {
        "symbol": symbol,
        "interval": interval,
        "direction": direction,
        "score": score,
        "last_price": last,
        "entry": last if direction != "WAIT" else None,
        "stop_loss": (last - 1.5 * a14 if direction == "BUY" else last + 1.5 * a14) if direction != "WAIT" and a14 else None,
        "take_profit": (last + 3 * a14 if direction == "BUY" else last - 3 * a14) if direction != "WAIT" and a14 else None,
        "risk_reward": 2.0 if direction != "WAIT" and a14 else None,
        "confidence": score if direction == "BUY" else 100 - score if direction == "SELL" else 50,
        "ema20": e20,
        "ema50": e50,
        "rsi14": round(r14, 2) if r14 is not None else None,
        "atr14": a14,
        "reason": "; ".join(reasons),
        "warning": "Technical analysis only. No live orders.",
        "source": "Twelve Data"
    }


@app.get("/")
def home():
    return {
        "service": "Reza Trader API",
        "status": "online",
        "version": "2.2.0",
        "live_orders": False
    }


@app.get("/health")
@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "version": "2.2.0",
        "live_orders": False,
        "providers": {
            "crypto": "nobitex",
            "forex_gold": "twelve_data" if TWELVEDATA_API_KEY else "api_key_required"
        },
        "nobitex": "enabled",
        "forex": "enabled" if TWELVEDATA_API_KEY else "api_key_required"
    }


@app.get("/api/market/quote/{symbol}")
def market_quote(symbol: str):
    return quote(symbol)


def _refresh_forex_batch(batch):
    for symbol, provider_symbol in batch:
        try:
            data = get_json(
                TWELVE + "/price",
                {"symbol": provider_symbol, "apikey": TWELVEDATA_API_KEY}
            )
            if "price" not in data:
                raise ValueError(data.get("message", "Price unavailable"))
            price = float(data["price"])
            if price <= 0:
                raise ValueError("Invalid price")
            FOREX_PRICE_CACHE[symbol] = {
                "price": price,
                "updated_at": int(time.time()),
                "source": "Twelve Data",
                "status": "available",
                "error": None
            }
        except (HTTPException, ValueError, TypeError) as exc:
            previous = FOREX_PRICE_CACHE.get(symbol, {})
            previous["error"] = str(
                exc.detail if isinstance(exc, HTTPException) else exc
            )
            previous["status"] = (
                "stale" if previous.get("price") is not None else "unavailable"
            )
            FOREX_PRICE_CACHE[symbol] = previous


def refresh_forex_prices():
    global FOREX_ROTATION_INDEX, FOREX_GOLD_NEXT_REFRESH
    global FOREX_MAJOR_NEXT_REFRESH, FOREX_ROTATION_NEXT_REFRESH
    if not TWELVEDATA_API_KEY:
        return

    now = time.time()

    # Gold is the user's primary instrument: refresh every 5 minutes.
    if now >= FOREX_GOLD_NEXT_REFRESH:
        _refresh_forex_batch([("XAUUSD", FOREX_SYMBOLS["XAUUSD"])])
        FOREX_GOLD_NEXT_REFRESH = now + FOREX_GOLD_REFRESH_SECONDS

    # Other core FX pairs refresh every 30 minutes to protect the API allowance.
    if now >= FOREX_MAJOR_NEXT_REFRESH:
        majors = [
            (symbol, FOREX_SYMBOLS[symbol])
            for symbol in FOREX_CORE_SYMBOLS
            if symbol != "XAUUSD" and symbol in FOREX_SYMBOLS
        ]
        _refresh_forex_batch(majors)
        FOREX_MAJOR_NEXT_REFRESH = now + FOREX_MAJOR_REFRESH_SECONDS

    # Remaining pairs rotate in small batches once per hour.
    if now >= FOREX_ROTATION_NEXT_REFRESH:
        secondary = [
            item for item in FOREX_SYMBOLS.items()
            if item[0] not in FOREX_CORE_SYMBOLS
        ]
        if secondary:
            batch = []
            for offset in range(min(FOREX_ROTATION_BATCH_SIZE, len(secondary))):
                index = (FOREX_ROTATION_INDEX + offset) % len(secondary)
                batch.append(secondary[index])
            FOREX_ROTATION_INDEX = (FOREX_ROTATION_INDEX + len(batch)) % len(secondary)
            FOREX_ROTATION_NEXT_REFRESH = now + FOREX_ROTATION_REFRESH_SECONDS
            _refresh_forex_batch(batch)


@app.get("/api/markets")
def markets():
    # Keep one provider outage from hiding every other market.
    provider_errors = {}
    try:
        crypto = crypto_catalog()
    except HTTPException as exc:
        crypto = []
        provider_errors["nobitex"] = exc.detail

    refresh_forex_prices()

    forex = []
    now = int(time.time())
    for symbol, provider_symbol in FOREX_SYMBOLS.items():
        cached_price = FOREX_PRICE_CACHE.get(symbol, {})
        updated_at = cached_price.get("updated_at")
        age_seconds = max(0, now - updated_at) if updated_at else None
        refresh_interval = (
            FOREX_GOLD_REFRESH_SECONDS if symbol == "XAUUSD"
            else FOREX_MAJOR_REFRESH_SECONDS if symbol in FOREX_CORE_SYMBOLS
            else FOREX_ROTATION_REFRESH_SECONDS
        )
        status = cached_price.get("status", "queued")
        if age_seconds is not None and age_seconds > refresh_interval * FOREX_STALE_MULTIPLIER:
            status = "stale"
        forex.append({
            "symbol": symbol,
            "provider_symbol": provider_symbol,
            "source": "Twelve Data",
            "status": status if TWELVEDATA_API_KEY else "api_key_required",
            "price": cached_price.get("price"),
            "updated_at": updated_at,
            "age_seconds": age_seconds,
            "refresh_interval_seconds": refresh_interval,
            "error": cached_price.get("error")
        })

    return {
        "markets": crypto + forex,
        "crypto_count": len(crypto),
        "forex_count": len(forex),
        "server_time": now,
        "provider_errors": provider_errors,
        "live_orders": False
    }


@app.get("/api/candles")
def candles(
    symbol: str,
    interval: str = "15min",
    outputsize: int = 100
):
    return {
        "symbol": symbol,
        "interval": interval,
        "candles": get_candles(symbol, interval, outputsize)
    }


@app.get("/api/analyze")
def analyze_endpoint(symbol: str, interval: str = "15min"):
    return analyze(symbol, interval)


@app.get("/api/analysis/{symbol}")
def analysis_compat(symbol: str, interval: str = "15min"):
    return analyze(symbol, interval)


# Research-only adaptive strategy evaluation. This module never places orders.
def _evaluate_candidate(candles, start, end, fast, slow, rsi_low, rsi_high, cost_bps=2.0):
    closes = [c["close"] for c in candles]
    trades = []
    i = max(start, slow + 1)
    end = min(end, len(candles) - 1)

    while i < end - 1:
        prefix = closes[:i + 1]
        fast_ema = ema(prefix, fast)
        slow_ema = ema(prefix, slow)
        momentum = rsi(prefix)
        volatility = atr(candles[:i + 1])
        if not fast_ema or not slow_ema or not momentum or not volatility or volatility <= 0:
            i += 1
            continue

        direction = None
        if fast_ema > slow_ema and closes[i] > fast_ema and rsi_low < momentum < rsi_high:
            direction = "BUY"
        elif fast_ema < slow_ema and closes[i] < fast_ema and (100-rsi_high) < momentum < (100-rsi_low):
            direction = "SELL"

        if not direction:
            i += 1
            continue

        entry = candles[i + 1]["open"]
        risk_distance = 1.5 * volatility
        reward_distance = 3.0 * volatility
        stop = entry - risk_distance if direction == "BUY" else entry + risk_distance
        target = entry + reward_distance if direction == "BUY" else entry - reward_distance
        exit_price = candles[min(i + 24, end)]["close"]
        exit_index = min(i + 24, end)
        outcome = "TIME"

        for j in range(i + 1, min(i + 25, end + 1)):
            bar = candles[j]
            if direction == "BUY":
                hit_stop = bar["low"] <= stop
                hit_target = bar["high"] >= target
            else:
                hit_stop = bar["high"] >= stop
                hit_target = bar["low"] <= target
            # Conservative handling when both levels fall inside one candle.
            if hit_stop:
                exit_price, outcome, exit_index = stop, "LOSS", j
                break
            if hit_target:
                exit_price, outcome, exit_index = target, "WIN", j
                break

        gross = (exit_price - entry) if direction == "BUY" else (entry - exit_price)
        fee = entry * (cost_bps / 10000.0)
        net_r = (gross - fee) / risk_distance
        trades.append({"r": net_r, "outcome": outcome, "entry_index": i + 1, "exit_index": exit_index})
        i = max(i + 1, exit_index + 1)

    if not trades:
        return {"trades": 0, "win_rate": 0.0, "net_r": 0.0, "profit_factor": 0.0, "max_drawdown_r": 0.0}

    wins = [x["r"] for x in trades if x["r"] > 0]
    losses = [abs(x["r"]) for x in trades if x["r"] < 0]
    equity = peak = drawdown = 0.0
    for trade in trades:
        equity += trade["r"]
        peak = max(peak, equity)
        drawdown = max(drawdown, peak - equity)
    return {
        "trades": len(trades),
        "win_rate": round(100 * sum(1 for x in trades if x["r"] > 0) / len(trades), 2),
        "net_r": round(sum(x["r"] for x in trades), 2),
        "profit_factor": round(sum(wins) / sum(losses), 2) if losses else (99.0 if wins else 0.0),
        "max_drawdown_r": round(drawdown, 2)
    }


def adaptive_backtest(symbol, interval="15min", cost_bps=2.0):
    candles = get_candles(symbol, interval, 500)
    if len(candles) < 140:
        raise HTTPException(status_code=422, detail="At least 140 historical candles are required.")
    split = int(len(candles) * 0.7)
    candidates = [
        (10, 40, 48, 68), (10, 50, 50, 70),
        (20, 50, 48, 68), (20, 60, 50, 70),
        (12, 48, 45, 65), (15, 55, 50, 68)
    ]
    ranked = []
    for fast, slow, low, high in candidates:
        result = _evaluate_candidate(candles, 0, split, fast, slow, low, high, cost_bps)
        ranked.append({"parameters": {"ema_fast": fast, "ema_slow": slow, "rsi_low": low, "rsi_high": high}, "train": result})
    ranked.sort(key=lambda x: (x["train"]["net_r"], x["train"]["profit_factor"]), reverse=True)
    best = ranked[0]
    p = best["parameters"]
    test = _evaluate_candidate(candles, split, len(candles)-1, p["ema_fast"], p["ema_slow"], p["rsi_low"], p["rsi_high"], cost_bps)
    eligible = (
        test["trades"] >= 20 and test["win_rate"] >= 55
        and test["profit_factor"] >= 1.2 and test["net_r"] > 0
        and test["max_drawdown_r"] <= 5
    )
    return {
        "symbol": symbol.upper(), "interval": interval,
        "method": "train_test_parameter_selection",
        "candles": len(candles), "train_candles": split,
        "test_candles": len(candles)-split,
        "selected_parameters": p,
        "train_metrics": best["train"],
        "out_of_sample_metrics": test,
        "paper_test_eligible": eligible,
        "live_trading_enabled": False,
        "warning": "Research estimate only. No walk-forward rolling validation, broker spread model, slippage model, or live execution. Passing this test never authorizes live orders."
    }


@app.get("/api/ai/status")
def ai_status():
    return {
        "engine": "multi_strategy_walk_forward_research",
        "status": "research_only",
        "machine_learning_model": False,
        "self_modifying_live_strategy": False,
        "live_trading_enabled": False,
        "capabilities": [
            "trend_pullback", "donchian_breakout", "rsi_bollinger_reversion",
            "expanding_window_walk_forward", "quality_filtered_research_signals",
            "multi_timeframe_technical_context", "headline_news_context",
            "economic_calendar_news_filter", "cross_market_correlation",
            "forecast_outcome_tracking", "manual_risk_sizing", "paper_trade_journal"
        ],
        "next_requirements": [
            "broker_specific_spread_commission_slippage",
            "larger_prospective_forecast_sample",
            "persistent_server_side_journal",
            "background_push_infrastructure",
            "broker_connection_and_explicit_human_approval"
        ]
    }


@app.get("/api/ai/backtest/{symbol}")
def ai_backtest_endpoint(symbol: str, interval: str = "15min", cost_bps: float = 2.0):
    if cost_bps < 0 or cost_bps > 100:
        raise HTTPException(status_code=400, detail="cost_bps must be between 0 and 100.")
    return adaptive_backtest(symbol, interval, cost_bps)


@app.get("/api/ai/walk-forward/{symbol}")
def ai_walk_forward_endpoint(symbol: str, interval: str = "15min", cost_bps: float = 4.0):
    if cost_bps < 0 or cost_bps > 200:
        raise HTTPException(status_code=400, detail="cost_bps must be between 0 and 200.")
    history = get_candles(symbol, interval, 5000)
    try:
        result = walk_forward(history, cost_bps=cost_bps)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    result.update({"symbol": symbol.upper(), "interval": interval})
    return result


def _validate_and_anchor_signal_quote(result, history, symbol, interval):
    """Anchor a research setup to a freshly requested provider quote, never a stale candle close."""
    interval_seconds = {
        "1min": 60, "5min": 300, "15min": 900, "30min": 1800,
        "1h": 3600, "4h": 14400, "1day": 86400
    }.get(interval)
    if not interval_seconds or not history:
        result["original_direction"] = result.get("direction")
        result["direction"] = "WAIT"
        result["reason"] = (str(result.get("reason") or "") + "; زمان آخرین کندل قابل اعتبارسنجی نیست").strip("; ")
        return result

    latest = history[-1]
    try:
        candle_time = datetime.fromisoformat(str(latest["datetime"]).replace(" ", "T"))
        if candle_time.tzinfo is None:
            candle_time = candle_time.replace(tzinfo=timezone.utc)
        else:
            candle_time = candle_time.astimezone(timezone.utc)
        candle_age = max(0.0, time.time() - (candle_time + timedelta(seconds=interval_seconds)).timestamp())
    except (KeyError, TypeError, ValueError):
        candle_age = float("inf")

    if candle_age > interval_seconds * 2:
        result["original_direction"] = result.get("direction")
        result["direction"] = "WAIT"
        result["reason"] = (str(result.get("reason") or "") + "; داده کندل بیش از حد قدیمی است").strip("; ")
        result["quote_validation"] = {"status": "blocked", "reason": "stale_or_unparseable_candle", "candle_age_seconds": None if not isfinite(candle_age) else round(candle_age, 1)}
        return result

    try:
        live = quote(symbol)
        live_price = float(live.get("price"))
        if not isfinite(live_price) or live_price <= 0:
            raise ValueError("Invalid quote")
        provider_age = live.get("age_seconds")
        if provider_age is not None and float(provider_age) > 20:
            raise ValueError("Provider quote is stale")
    except Exception:
        result["original_direction"] = result.get("direction")
        result["direction"] = "WAIT"
        result["reason"] = (str(result.get("reason") or "") + "; قیمت تازه دریافت نشد؛ ورود ممنوع").strip("; ")
        result["quote_validation"] = {"status": "blocked", "reason": "fresh_quote_unavailable"}
        return result

    candle_close = float(latest["close"])
    risk = float(result.get("risk_distance") or 0)
    drift = abs(live_price - candle_close)
    max_drift = risk * 0.35
    if risk <= 0 or drift > max_drift:
        result["original_direction"] = result.get("direction")
        result["direction"] = "WAIT"
        result["reason"] = (str(result.get("reason") or "") + "; قیمت بازار از نقطه مرجع بیش از حد فاصله گرفته؛ سیگنال منقضی شد").strip("; ")
        result["quote_validation"] = {
            "status": "blocked", "reason": "price_drift_exceeded",
            "candle_close": candle_close, "quote_price": live_price,
            "drift": round(drift, 8), "max_allowed_drift": round(max_drift, 8)
        }
        return result

    direction = result.get("direction")
    if direction not in ("BUY", "SELL"):
        return result
    params = result.get("parameters") or {}
    target_r = float(params.get("target_r") or result.get("risk_reward") or 0)
    if target_r <= 0:
        result["original_direction"] = direction
        result["direction"] = "WAIT"
        result["reason"] = (str(result.get("reason") or "") + "; پارامتر هدف معتبر نیست").strip("; ")
        return result

    if direction == "BUY":
        result["stop_loss"] = live_price - risk
        result["take_profit_1"] = live_price + risk
        result["take_profit_2"] = live_price + target_r * risk
    else:
        result["stop_loss"] = live_price + risk
        result["take_profit_1"] = live_price - risk
        result["take_profit_2"] = live_price - target_r * risk
    result["entry_reference"] = live_price
    result["take_profit"] = result["take_profit_2"]
    result["break_even_trigger"] = result["take_profit_1"]
    result["entry_reference_basis"] = "fresh_provider_quote_response_not_broker_tick"
    result["quote_validation"] = {
        "status": "accepted",
        "source": live.get("source", "market_provider"),
        "provider_age_seconds": provider_age,
        "received_at": datetime.now(timezone.utc).isoformat(),
        "age_basis": "time_since_server_received_response; provider tick timestamp not supplied",
        "candle_age_seconds": round(candle_age, 1),
        "reference_candle_close": candle_close,
        "quote_price": live_price,
        "drift": round(drift, 8),
        "max_allowed_drift": round(max_drift, 8)
    }
    result["reason"] = (str(result.get("reason") or "") + "; سطوح قیمت بر اساس پاسخ تازه منبع بازار محاسبه شد؛ قیمت بروکر MT5 ممکن است متفاوت باشد").strip("; ")
    return result


def _multi_timeframe_confirmation(symbol, direction):
    """Require 15m, 1h and 4h technical agreement before showing an actionable setup."""
    if direction not in ("BUY", "SELL"):
        return {"status": "not_checked", "confirmed": False, "timeframes": {}, "reasons": []}
    expected = "BULLISH" if direction == "BUY" else "BEARISH"
    intervals = (("15min", 600), ("1h", 1800), ("4h", 3600))
    details, reasons = {}, []
    for interval, ttl in intervals:
        try:
            analysis = cached(
                "mtf_confirmation:" + symbol.upper() + ":" + interval,
                lambda interval=interval: market_technical(get_candles(symbol, interval, 220)),
                ttl
            )
            details[interval] = {
                "direction": analysis.get("direction"), "score": analysis.get("score"),
                "last_price": analysis.get("last_price"), "last_candle_time": analysis.get("last_candle_time")
            }
            if analysis.get("direction") != expected:
                reasons.append(interval + ": " + str(analysis.get("direction") or "داده نامشخص"))
        except Exception:
            details[interval] = {"direction": "UNAVAILABLE", "score": None}
            reasons.append(interval + ": داده تایم‌فریم در دسترس نیست")
    confirmed = len(details) == 3 and all(item.get("direction") == expected for item in details.values())
    return {
        "status": "confirmed" if confirmed else "blocked", "confirmed": confirmed,
        "required_direction": expected, "timeframes": details, "reasons": reasons,
        "rule": "15min + 1h + 4h must all agree"
    }


@app.get("/api/ai/signal/{symbol}")
def ai_signal_endpoint(symbol: str, interval: str = "15min", cost_bps: float = 4.0):
    if cost_bps < 0 or cost_bps > 200:
        raise HTTPException(status_code=400, detail="cost_bps must be between 0 and 200.")
    history = get_candles(symbol, interval, 5000)
    try:
        result = strategy_signal(history, cost_bps=cost_bps)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    try:
        calendar_data = economic_calendar(symbol)
        active_events = calendar_data.get("active_risk_events", [])
        calendar_unavailable = calendar_data.get("status") == "UNAVAILABLE"
        blocked = bool(active_events) or calendar_unavailable
        result["news_filter"] = {
            "status": "unavailable" if calendar_unavailable else "available",
            "blocked": blocked,
            "active_events": active_events,
            "provider": calendar_data.get("provider"),
            "reason": calendar_data.get("error") if calendar_unavailable else None
        }
        if blocked:
            result["original_direction"] = result.get("direction")
            result["direction"] = "WAIT"
            reason = "تقویم اقتصادی در دسترس نیست" if calendar_unavailable else "توقف به علت خبر اقتصادی مهم"
            result["reason"] = (str(result.get("reason") or "") + "; " + reason).strip("; ")
    except Exception:
        result["original_direction"] = result.get("direction")
        result["direction"] = "WAIT"
        result["news_filter"] = {
            "status": "unavailable",
            "blocked": True,
            "active_events": [],
            "reason": "تقویم اقتصادی در دسترس نیست؛ برای احتیاط سیگنال به WAIT تبدیل شد."
        }
        result["reason"] = (str(result.get("reason") or "") + "; تقویم اقتصادی در دسترس نیست").strip("; ")
    if result.get("direction") in ("BUY", "SELL"):
        mtf = _multi_timeframe_confirmation(symbol, result["direction"])
        result["multi_timeframe_filter"] = mtf
        if not mtf["confirmed"]:
            result["original_direction"] = result.get("direction")
            result["direction"] = "WAIT"
            detail = "؛ ".join(mtf.get("reasons") or ["هم‌جهتی سه تایم‌فریم تأیید نشد"])
            result["reason"] = (str(result.get("reason") or "") + "; فیلتر چندتایم‌فریمی: " + detail).strip("; ")
    result.update({"symbol": symbol.upper(), "interval": interval})
    if result.get("direction") in ("BUY", "SELL"):
        result = _validate_and_anchor_signal_quote(result, history, symbol, interval)
    return result


@app.get("/api/intelligence/{symbol}")
def market_intelligence_endpoint(symbol: str):
    """Unified multi-factor market context; research only, no orders."""
    return build_intelligence(symbol, get_candles)
