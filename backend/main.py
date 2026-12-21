
import os
import time
import requests
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="Reza Trader API", version="1.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

TWELVEDATA_API_KEY = os.getenv("TWELVEDATA_API_KEY", "").strip()
NOBITEX_API = "https://apiv2.nobitex.ir"
TWELVE_API = "https://api.twelvedata.com"

CRYPTO_SYMBOLS = {
    "BTCUSD": "BTCUSDT",
    "BTCUSDT": "BTCUSDT",
    "ETHUSD": "ETHUSDT",
    "ETHUSDT": "ETHUSDT",
    "BNBUSD": "BNBUSDT",
    "BNBUSDT": "BNBUSDT",
    "SOLUSD": "SOLUSDT",
    "SOLUSDT": "SOLUSDT",
    "XRPUSD": "XRPUSDT",
    "XRPUSDT": "XRPUSDT",
    "DOGEUSD": "DOGEUSDT",
    "DOGEUSDT": "DOGEUSDT",
    "LTCUSD": "LTCUSDT",
    "LTCUSDT": "LTCUSDT",
    "TONUSD": "TONUSDT",
    "TONUSDT": "TONUSDT",
}

FOREX_SYMBOLS = {
    "EURUSD": "EUR/USD",
    "GBPUSD": "GBP/USD",
    "USDJPY": "USD/JPY",
    "AUDUSD": "AUD/USD",
    "USDCAD": "USD/CAD",
    "USDCHF": "USD/CHF",
    "XAUUSD": "XAU/USD",
}

QUOTE_CACHE = {}
CACHE_SECONDS = 15


def get_json(url, params=None):
    try:
        response = requests.get(
            url,
            params=params,
            timeout=20,
            headers={"User-Agent": "RezaTrader/1.2"}
        )
        response.raise_for_status()
        return response.json()
    except requests.RequestException as exc:
        raise HTTPException(
            status_code=503,
            detail="Market data provider unavailable: " + str(exc)
        )


def nobitex_quote(market_symbol):
    now = time.time()
    cached = QUOTE_CACHE.get(market_symbol)

    if cached and now - cached["_cached_at"] < CACHE_SECONDS:
        return cached["data"]

    data = get_json(
        NOBITEX_API + "/v3/orderbook/" + market_symbol
    )

    if data.get("status") != "ok":
        raise HTTPException(
            status_code=503,
            detail="Nobitex market unavailable: " + market_symbol
        )

    price = data.get("lastTradePrice")

    if price is None:
        raise HTTPException(
            status_code=503,
            detail="Nobitex did not return lastTradePrice."
        )

    try:
        price = float(price)
    except (TypeError, ValueError):
        raise HTTPException(
            status_code=503,
            detail="Invalid price returned by Nobitex."
        )

    if price <= 0:
        raise HTTPException(
            status_code=503,
            detail="Invalid market price."
        )

    last_update = data.get("lastUpdate")
    updated_at = None

    if last_update is not None:
        try:
            updated_at = int(last_update) // 1000
        except (TypeError, ValueError):
            updated_at = None

    result = {
        "symbol": market_symbol,
        "price": price,
        "change_pct": None,
        "source": "Nobitex",
        "market": market_symbol,
        "quote_currency": "USDT",
        "updated_at": updated_at,
        "age_seconds": (
            max(0, int(now) - updated_at)
            if updated_at is not None else None
        ),
        "warning": "Last traded price from Nobitex. USDT is not exactly USD."
    }

    QUOTE_CACHE[market_symbol] = {
        "_cached_at": now,
        "data": result
    }

    return result


def quote(symbol):
    symbol = symbol.upper().replace("/", "")

    if symbol in CRYPTO_SYMBOLS:
        market_symbol = CRYPTO_SYMBOLS[symbol]
        item = nobitex_quote(market_symbol)

        result = dict(item)
        result["symbol"] = symbol
        return result

    if symbol in FOREX_SYMBOLS:
        if not TWELVEDATA_API_KEY:
            raise HTTPException(
                status_code=503,
                detail="Forex and gold feed needs a Twelve Data API key."
            )

        data = get_json(
            TWELVE_API + "/price",
            {
                "symbol": FOREX_SYMBOLS[symbol],
                "apikey": TWELVEDATA_API_KEY
            }
        )

        if "price" not in data:
            raise HTTPException(
                status_code=503,
                detail=data.get("message", "Price unavailable")
            )

        return {
            "symbol": symbol,
            "price": float(data["price"]),
            "change_pct": None,
            "source": "Twelve Data"
        }

    raise HTTPException(status_code=404, detail="Unsupported symbol")


def get_candles(symbol, interval="15min", outputsize=100):
    symbol = symbol.upper().replace("/", "")

    if symbol in CRYPTO_SYMBOLS:
        raise HTTPException(
            status_code=503,
            detail="Crypto candle feed is not configured. No signal generated."
        )

    if symbol not in FOREX_SYMBOLS:
        raise HTTPException(status_code=404, detail="Unsupported symbol")

    if not TWELVEDATA_API_KEY:
        raise HTTPException(
            status_code=503,
            detail="Candle feed needs a Twelve Data API key."
        )

    data = get_json(
        TWELVE_API + "/time_series",
        {
            "symbol": FOREX_SYMBOLS[symbol],
            "interval": interval,
            "outputsize": outputsize,
            "apikey": TWELVEDATA_API_KEY,
            "format": "JSON"
        }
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
                "close": float(item["close"])
            })
        except (KeyError, TypeError, ValueError):
            continue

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
        result = (value * multiplier) + (
            result * (1 - multiplier)
        )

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

    if score >= 70:
        direction = "BUY"
    elif score <= 30:
        direction = "SELL"
    else:
        direction = "WAIT"

    return {
        "symbol": symbol,
        "interval": interval,
        "direction": direction,
        "score": score,
        "last_price": last,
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
        "version": "1.2.0",
        "live_orders": False
    }


@app.get("/health")
@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "version": "1.2.0",
        "live_orders": False
    }


@app.get("/api/market/quote/{symbol}")
def market_quote(symbol: str):
    return quote(symbol)


@app.get("/api/markets")
def markets():
    symbols = [
        "BTCUSD", "ETHUSD", "BNBUSD",
        "SOLUSD", "XRPUSD", "DOGEUSD",
        "LTCUSD", "TONUSD",
        "EURUSD", "GBPUSD", "USDJPY",
        "XAUUSD"
    ]

    results = []

    for symbol in symbols:
        try:
            results.append(quote(symbol))
        except HTTPException as exc:
            results.append({
                "symbol": symbol,
                "price": None,
                "status": "unavailable",
                "error": exc.detail
            })

    return {"markets": results}


@app.get("/api/candles")
def candles(symbol: str, interval: str = "15min", outputsize: int = 100):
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
