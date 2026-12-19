import os
import requests
from datetime import datetime, timezone
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

app = FastAPI(title="Reza Trader API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

BINANCE_URL = "https://api.binance.com"
TWELVE_URL = "https://api.twelvedata.com"

CRYPTO = {
    "BTCUSD": "BTCUSDT",
    "ETHUSD": "ETHUSDT",
    "BNBUSD": "BNBUSDT",
    "SOLUSD": "SOLUSDT",
    "XRPUSD": "XRPUSDT",
    "DOGEUSD": "DOGEUSDT",
}

FOREX = {
    "EURUSD": "EUR/USD",
    "GBPUSD": "GBP/USD",
    "USDJPY": "USD/JPY",
    "AUDUSD": "AUD/USD",
    "USDCAD": "USD/CAD",
    "USDCHF": "USD/CHF",
    "XAUUSD": "XAU/USD",
}

INTERVALS = {
    "1m": "1min",
    "5m": "5min",
    "15m": "15min",
    "30m": "30min",
    "1h": "1h",
    "4h": "4h",
    "1d": "1day",
}

BINANCE_INTERVALS = {
    "1m": "1m",
    "5m": "5m",
    "15m": "15m",
    "30m": "30m",
    "1h": "1h",
    "4h": "4h",
    "1d": "1d",
}


def get_json(url, params=None):
    try:
        response = requests.get(url, params=params, timeout=15)
        response.raise_for_status()
        data = response.json()
        if isinstance(data, dict) and data.get("status") == "error":
            raise ValueError(data.get("message", "Data provider error"))
        return data
    except Exception as exc:
        raise HTTPException(status_code=502, detail=str(exc))


def twelve_data(params):
    api_key = os.getenv("TWELVEDATA_API_KEY", "").strip()
    if not api_key:
        raise HTTPException(
            status_code=503,
            detail="Twelve Data API key is not configured on the server."
        )
    params["apikey"] = api_key
    data = get_json(f"{TWELVE_URL}/time_series", params)
    if "values" not in data:
        raise HTTPException(
            status_code=502,
            detail=data.get("message", "No market data returned.")
        )
    return data["values"]


def get_candles(symbol, interval="15m", limit=100):
    symbol = symbol.upper().replace("/", "")
    limit = max(20, min(limit, 500))

    if symbol in CRYPTO:
        data = get_json(
            f"{BINANCE_URL}/api/v3/klines",
            {
                "symbol": CRYPTO[symbol],
                "interval": BINANCE_INTERVALS.get(interval, "15m"),
                "limit": limit,
            },
        )
        return [
            {
                "time": datetime.fromtimestamp(
                    row[0] / 1000, tz=timezone.utc
                ).isoformat(),
                "open": float(row[1]),
                "high": float(row[2]),
                "low": float(row[3]),
                "close": float(row[4]),
                "volume": float(row[5]),
            }
            for row in data
        ]

    if symbol in FOREX:
        values = twelve_data({
            "symbol": FOREX[symbol],
            "interval": INTERVALS.get(interval, "15min"),
            "outputsize": limit,
            "format": "JSON",
        })
        return [
            {
                "time": row["datetime"],
                "open": float(row["open"]),
                "high": float(row["high"]),
                "low": float(row["low"]),
                "close": float(row["close"]),
                "volume": float(row.get("volume") or 0),
            }
            for row in reversed(values)
        ]

    raise HTTPException(status_code=400, detail="Unsupported symbol.")


def ema(values, period):
    if len(values) < period:
        return None
    multiplier = 2 / (period + 1)
    result = sum(values[:period]) / period
    for value in values[period:]:
        result = (value - result) * multiplier + result
    return result


def calculate_rsi(values, period=14):
    if len(values) <= period:
        return None

    gains = []
    losses = []
    for i in range(1, len(values)):
        change = values[i] - values[i - 1]
        gains.append(max(change, 0))
        losses.append(max(-change, 0))

    avg_gain = sum(gains[:period]) / period
    avg_loss = sum(losses[:period]) / period

    for i in range(period, len(gains)):
        avg_gain = (avg_gain * (period - 1) + gains[i]) / period
        avg_loss = (avg_loss * (period - 1) + losses[i]) / period

    if avg_loss == 0:
        return 100.0

    relative_strength = avg_gain / avg_loss
    return 100 - (100 / (1 + relative_strength))


def calculate_atr(candles, period=14):
    if len(candles) <= period:
        return None

    ranges = []
    for i in range(1, len(candles)):
        current = candles[i]
        previous_close = candles[i - 1]["close"]
        ranges.append(max(
            current["high"] - current["low"],
            abs(current["high"] - previous_close),
            abs(current["low"] - previous_close),
        ))

    return sum(ranges[-period:]) / period


@app.get("/")
def root():
    return {
        "app": "Reza Trader",
        "status": "online",
        "message": "Market data API is running.",
    }


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "reza-trader-api",
        "time": datetime.now(timezone.utc).isoformat(),
    }


@app.get("/api/markets")
def markets():
    results = []

    for symbol, pair in CRYPTO.items():
        try:
            data = get_json(
                f"{BINANCE_URL}/api/v3/ticker/price",
                {"symbol": pair},
            )
            results.append({
                "symbol": symbol,
                "price": float(data["price"]),
                "source": "Binance",
                "status": "live",
            })
        except Exception as exc:
            results.append({
                "symbol": symbol,
                "price": None,
                "source": "Binance",
                "status": "unavailable",
                "error": str(exc),
            })

    for symbol, pair in FOREX.items():
        try:
            values = twelve_data({
                "symbol": pair,
                "interval": "1min",
                "outputsize": 1,
                "format": "JSON",
            })
            results.append({
                "symbol": symbol,
                "price": float(values[0]["close"]),
                "source": "Twelve Data",
                "status": "live",
            })
        except Exception as exc:
            results.append({
                "symbol": symbol,
                "price": None,
                "source": "Twelve Data",
                "status": "unavailable",
                "error": str(exc),
            })

    return {"markets": results}


@app.get("/api/candles")
def candles(
    symbol: str = Query(...),
    interval: str = Query("15m"),
    limit: int = Query(100, ge=20, le=500),
):
    data = get_candles(symbol, interval, limit)
    return {
        "symbol": symbol.upper(),
        "interval": interval,
        "count": len(data),
        "candles": data,
    }


@app.get("/api/analyze")
def analyze(
    symbol: str = Query(...),
    interval: str = Query("15m"),
):
    data = get_candles(symbol, interval, 200)

    if len(data) < 60:
        raise HTTPException(
            status_code=422,
            detail="Not enough candles to analyze this market."
        )

    closes = [item["close"] for item in data]
    ema20 = ema(closes, 20)
    ema50 = ema(closes, 50)
    rsi = calculate_rsi(closes)
    atr = calculate_atr(data)
    last_price = closes[-1]

    signal = "WAIT"
    reason = "Conditions are not clear."

    if ema20 > ema50 and 50 <= rsi < 70:
        signal = "BUY"
        reason = "EMA20 is above EMA50 and RSI confirms upward momentum."
    elif ema20 < ema50 and 30 < rsi <= 50:
        signal = "SELL"
        reason = "EMA20 is below EMA50 and RSI confirms downward momentum."

    stop_loss = None
    take_profit = None

    if atr is not None and signal == "BUY":
        stop_loss = last_price - (1.5 * atr)
        take_profit = last_price + (2 * atr)
    elif atr is not None and signal == "SELL":
        stop_loss = last_price + (1.5 * atr)
        take_profit = last_price - (2 * atr)

    return {
        "symbol": symbol.upper(),
        "interval": interval,
        "signal": signal,
        "reason": reason,
        "entry": round(last_price, 6),
        "stop_loss": round(stop_loss, 6) if stop_loss else None,
        "take_profit": round(take_profit, 6) if take_profit else None,
        "ema20": round(ema20, 6),
        "ema50": round(ema50, 6),
        "rsi14": round(rsi, 2) if rsi is not None else None,
        "atr14": round(atr, 6) if atr is not None else None,
        "candle_time": data[-1]["time"],
        "note": "Educational analysis only. No live orders are placed.",
        @app.get("/api/health")
def api_health():
    return {"status": "ok", "version": "1.0.0"}


@app.get("/api/market/quote/{symbol}")
def market_quote(symbol: str):
    symbol = symbol.upper()

    if symbol in CRYPTO:
        data = get_json(
            f"{BINANCE_URL}/api/v3/ticker/24hr",
            {"symbol": CRYPTO[symbol]}
        )
        return {
            "symbol": symbol,
            "price": float(data["lastPrice"]),
            "change_pct": float(data["priceChangePercent"]),
            "source": "Binance"
        }

    if symbol in FOREX:
        values = twelve_data({
            "symbol": FOREX[symbol],
            "interval": "1min",
            "outputsize": 1,
            "format": "JSON"
        })
        return {
            "symbol": symbol,
            "price": float(values[0]["close"]),
            "change_pct": None,
            "source": "Twelve Data"
        }

    raise HTTPException(status_code=400, detail="Unsupported symbol")


@app.get("/api/analysis/{symbol}")
def analysis_compat(
    symbol: str,
    interval: str = "15m"
):
    data = get_candles(symbol, interval, 200)
    closes = [c["close"] for c in data]

    if len(closes) < 60:
        raise HTTPException(status_code=422, detail="Not enough data")

    e20 = ema(closes, 20)
    e50 = ema(closes, 50)
    rsi = calculate_rsi(closes)

    direction = "WAIT"
    score = 50
    reason = "شرایط ورود کامل نیست."

    if e20 > e50 and 50 <= rsi < 70:
        direction = "BUY"
        score = 75
        reason = "روند صعودی؛ EMA20 بالاتر از EMA50 است."
    elif e20 < e50 and 30 < rsi <= 50:
        direction = "SELL"
        score = 75
        reason = "روند نزولی؛ EMA20 پایین‌تر از EMA50 است."

    return {
        "symbol": symbol.upper(),
        "direction": direction,
        "score": score,
        "last_price": closes[-1],
        "ema20": e20,
        "ema50": e50,
        "rsi14": round(rsi, 2),
        "reason": reason,
        "warning": "تحلیل آموزشی است؛ سفارش واقعی اجرا نمی‌شود."
    }
