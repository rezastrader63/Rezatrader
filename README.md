# Reza Trader

A Persian, right-to-left, mobile-first trading research PWA. The application is designed for market observation and technical analysis only. **Live order execution is intentionally not implemented.**

## Current architecture

- Frontend: static HTML, CSS and JavaScript; installable as a PWA from Safari on iOS and supported Android browsers.
- API: FastAPI served by Uvicorn from `backend/main.py`.
- Crypto reference prices: Nobitex USDT markets.
- Forex and gold reference prices: Twelve Data.
- Charts and indicators: Twelve Data candle history; EMA20, EMA50, RSI14 and ATR14.
- Journal: currently stored locally in the browser/device.
- Deployment: Netlify for the static frontend; Render for the API.

## Required API environment

Set the following environment variable on the API service:

- `TWELVEDATA_API_KEY`: API key from Twelve Data.

The frontend default API URL is `https://reza-trader-api.onrender.com`. It can be changed in Settings.

## API endpoints

- `GET /health` and `GET /api/health`: service health and feature flags.
- `GET /api/markets`: crypto catalog and rotating forex/gold quotes.
- `GET /api/market/quote/{symbol}`: one supported symbol quote.
- `GET /api/candles?symbol=XAUUSD&interval=15min&outputsize=100`: OHLC candles.
- `GET /api/analyze?symbol=XAUUSD&interval=15min`: technical analysis.
- `GET /api/analysis/{symbol}?interval=15min`: compatibility alias.

Supported candle intervals: `1min`, `5min`, `15min`, `30min`, `1h`, `4h`, `1day`. The API caps requested candle history at 150 records.

## Important limitations

- Forex/gold quotes are rotated in batches to respect the configured Twelve Data request budget. Gold is prioritized in the first batch. A quote may therefore be marked queued or stale until its next refresh.
- Crypto prices are quoted against USDT, not a guaranteed USD conversion. The displayed value can differ from a broker's USD quote.
- Provider delays, outages, rate limits and regional network restrictions can make prices or candles unavailable. The API isolates a Nobitex catalog failure so forex/gold data can still be returned, and the UI must show unavailable data rather than invent a price.
- The technical signal score is a rule-based indicator score, not a statistically validated probability of profit. Backtesting and forward testing are required before relying on it.
- The journal is local to the current browser/device. Cross-device accounts and cloud journal synchronization are not enabled because a persistent database and authentication service have not yet been provisioned.
- Render free instances may sleep and their local filesystem is not a durable database. Do not store user credentials or promise persistent cloud records on the free ephemeral filesystem.
- No broker connection, automated trading, live order placement or financial execution is present.

## Local validation

```bash
python -m pip install -r requirements.txt
python -m compileall -q backend
python -c "from backend.main import app; print(app.title)"
python -m unittest discover -s tests -v
node --check app.js
node --check sw.js
```

## iPhone installation

1. Open the published HTTPS frontend in Safari.
2. Tap Share, then Add to Home Screen.
3. Reopen the installed app while connected to the internet so the service worker can fetch the current version.

This project is a technical research tool, not investment advice. Verify quotes against your broker before making any decision.
