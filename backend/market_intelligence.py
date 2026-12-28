"""News-aware, multi-timeframe market intelligence.

Scores are transparent heuristic indicators, not calibrated probabilities.
No trading or broker execution is performed here.
"""
from datetime import datetime, timezone
import requests

GDELT_URL = "https://api.gdeltproject.org/api/v2/doc/doc"


def _rsi(values, period=14):
    if len(values) <= period:
        return None
    changes = [values[i] - values[i-1] for i in range(1, len(values))]
    gains = sum(max(v, 0.0) for v in changes[-period:]) / period
    losses = sum(max(-v, 0.0) for v in changes[-period:]) / period
    if losses == 0:
        return 50.0 if gains == 0 else 100.0
    return 100.0 - 100.0 / (1.0 + gains / losses)


def _ema(values, period):
    if len(values) < period:
        return None
    alpha = 2.0 / (period + 1.0)
    value = sum(values[:period]) / period
    for item in values[period:]:
        value = alpha * item + (1.0 - alpha) * value
    return value


def _technical(candles):
    closes = [float(x["close"]) for x in candles]
    highs = [float(x["high"]) for x in candles]
    lows = [float(x["low"]) for x in candles]
    last = closes[-1]
    e20, e50 = _ema(closes, 20), _ema(closes, 50)
    rsi = _rsi(closes)
    ranges = []
    for i in range(1, len(candles)):
        ranges.append(max(highs[i]-lows[i], abs(highs[i]-closes[i-1]), abs(lows[i]-closes[i-1])))
    atr = sum(ranges[-14:]) / min(14, len(ranges)) if ranges else None
    prior_high = max(highs[-21:-1]) if len(highs) >= 21 else max(highs[:-1])
    prior_low = min(lows[-21:-1]) if len(lows) >= 21 else min(lows[:-1])
    score = 0
    reasons = []
    if e20 is not None and e50 is not None:
        if last > e20 and e20 > e50:
            score += 2
            reasons.append("روند صعودی بالای EMA20/50")
        elif last < e20 and e20 < e50:
            score -= 2
            reasons.append("روند نزولی زیر EMA20/50")
        elif last > e20:
            score += 1
            reasons.append("قیمت بالای EMA20")
        elif last < e20:
            score -= 1
            reasons.append("قیمت زیر EMA20")
    if rsi is not None:
        if 52 <= rsi <= 68:
            score += 1
            reasons.append("شتاب RSI مثبت")
        elif 32 <= rsi < 48:
            score -= 1
            reasons.append("شتاب RSI منفی")
        elif rsi > 75:
            reasons.append("RSI در محدوده اشباع خرید")
        elif rsi < 25:
            reasons.append("RSI در محدوده اشباع فروش")
    if len(closes) >= 6:
        momentum = (closes[-1] / closes[-6] - 1.0) * 100 if closes[-6] else 0
        if momentum > 0.15:
            score += 1
            reasons.append("مومنتوم پنج کندل مثبت")
        elif momentum < -0.15:
            score -= 1
            reasons.append("مومنتوم پنج کندل منفی")
    if last > prior_high:
        score += 1
        reasons.append("شکست سقف ۲۰ کندل")
    elif last < prior_low:
        score -= 1
        reasons.append("شکست کف ۲۰ کندل")
    direction = "BULLISH" if score >= 2 else "BEARISH" if score <= -2 else "NEUTRAL"
    return {
        "direction": direction,
        "score": score,
        "last_price": last,
        "ema20": e20,
        "ema50": e50,
        "rsi14": round(rsi, 2) if rsi is not None else None,
        "atr14": atr,
        "support_20": prior_low,
        "resistance_20": prior_high,
        "last_candle_time": candles[-1].get("datetime"),
        "reasons": reasons
    }


def _news_query(symbol):
    symbol = symbol.upper().replace("/", "")
    mapping = {
        "XAUUSD": "gold OR bullion OR XAUUSD",
        "EURUSD": "euro dollar OR EURUSD ECB Federal Reserve",
        "GBPUSD": "British pound dollar OR GBPUSD Bank of England",
        "USDJPY": "yen dollar OR USDJPY Bank of Japan",
        "BTCUSD": "Bitcoin OR BTC cryptocurrency",
        "ETHUSD": "Ethereum OR ETH cryptocurrency",
        "BNBUSD": "Binance BNB cryptocurrency",
        "SOLUSD": "Solana cryptocurrency",
        "XRPUSD": "XRP Ripple cryptocurrency",
        "TONUSD": "Toncoin cryptocurrency",
    }
    return mapping.get(symbol, symbol + " financial markets")


POSITIVE = ("rally", "surge", "gain", "rise", "bullish", "beat", "inflow", "approval", "easing", "cuts")
NEGATIVE = ("fall", "drop", "crash", "decline", "bearish", "miss", "outflow", "ban", "war", "sanction", "hike")


def _news(symbol):
    params = {
        "query": _news_query(symbol),
        "mode": "ArtList",
        "format": "json",
        "maxrecords": 12,
        "sort": "DateDesc",
        "timespan": "24h"
    }
    response = requests.get(GDELT_URL, params=params, timeout=12, headers={"User-Agent": "RezaTrader/4.4"})
    response.raise_for_status()
    payload = response.json()
    articles = []
    positive = negative = 0
    for item in payload.get("articles", [])[:12]:
        title = str(item.get("title") or "").strip()
        low = title.lower()
        p = sum(1 for word in POSITIVE if word in low)
        n = sum(1 for word in NEGATIVE if word in low)
        positive += p
        negative += n
        articles.append({
            "title": title,
            "source": item.get("domain"),
            "url": item.get("url"),
            "published_at": item.get("seendate"),
            "language": item.get("language"),
            "sentiment_hint": "positive" if p > n else "negative" if n > p else "mixed_or_unknown"
        })
    net = positive - negative
    sentiment = "BULLISH" if net >= 2 else "BEARISH" if net <= -2 else "MIXED"
    return {
        "provider": "GDELT",
        "window": "24h",
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "article_count": len(articles),
        "sentiment": sentiment,
        "sentiment_hint_score": net,
        "articles": articles,
        "limitations": "طبقه‌بندی احساسات واژه‌محور و مقدماتی است؛ تیتر خبر به‌تنهایی اثر واقعی خبر یا رابطه علت و معلولی را مشخص نمی‌کند."
    }


def build_intelligence(symbol, candle_loader):
    symbol = symbol.upper().replace("/", "")
    technical = {}
    errors = {}
    for interval in ("15min", "1h"):
        try:
            technical[interval] = _technical(candle_loader(symbol, interval, 160))
        except Exception as exc:
            technical[interval] = None
            errors[interval] = str(getattr(exc, "detail", "داده تکنیکال موقتاً در دسترس نیست"))
    try:
        news = _news(symbol)
    except Exception:
        news = {
            "provider": "GDELT",
            "window": "24h",
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "article_count": 0,
            "sentiment": "UNAVAILABLE",
            "sentiment_hint_score": 0,
            "articles": [],
            "error": "دریافت خبر در این لحظه ناموفق بود؛ جهت بازار از روی نبود خبر حدس زده نمی‌شود."
        }
    valid = [x for x in technical.values() if x]
    tech_score = sum(max(-4, min(4, x["score"])) for x in valid)
    news_score = max(-2, min(2, int(news.get("sentiment_hint_score", 0))))
    combined = tech_score + news_score
    direction = "BULLISH" if combined >= 3 else "BEARISH" if combined <= -3 else "NEUTRAL"
    agreement = (
        len({x["direction"] for x in valid}) == 1
        and bool(valid)
        and (news["sentiment"] in ("MIXED", "UNAVAILABLE") or news["sentiment"] == direction)
    )
    return {
        "symbol": symbol,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "directional_bias": direction,
        "directional_score": combined,
        "score_scale": "-10 to +10, heuristic not probability",
        "timeframes": technical,
        "news": news,
        "timeframe_agreement": agreement,
        "data_errors": errors,
        "important_warning": "این خروجی احتمال آماری کالیبره‌شده یا پیش‌بینی قطعی نیست. داده خبر ممکن است ناقص یا با تأخیر باشد؛ پیش از معامله، قیمت و خبر را با منبع بروکر و تقویم اقتصادی معتبر تطبیق بده.",
        "live_orders": False
    }
