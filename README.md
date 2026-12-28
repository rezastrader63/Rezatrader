# Reza Trader

A Persian, right-to-left, mobile-first trading research PWA. **Target frontend version: 4.1 candidate · target API version: 2.1.0.** See [CHANGELOG.md](CHANGELOG.md) for the consolidated feature list and [MT5 demo test plan](docs/DEMO_TEST_PLAN.md) for the manual test process. The application is designed for market observation and technical analysis only. **Live order execution is intentionally not implemented.**

## Current architecture

- Frontend: static HTML, CSS and JavaScript; installable as a PWA from Safari on iOS and supported Android browsers.
- API: FastAPI served by Uvicorn from `backend/main.py`.
- Crypto reference prices: Nobitex USDT markets.
- Forex and gold reference prices: Twelve Data.
- Charts and indicators: Twelve Data candle history requested in UTC for intraday intervals; the currently forming candle is excluded from signal calculations.
- Journal and forward paper-trade outcome tracking: stored locally in the browser/device; closed outcomes are resolved against later candle highs/lows with conservative stop-first handling. JSON backup/restore and CSV export are available for manual transfer between devices.
- Deployment: static HTTPS frontend hosting is configured separately from this repository; FastAPI API service is hosted on Render. The repository does not contain user account credentials or provider secrets.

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
- `GET /api/ai/status`: research engine status and execution safety flags.
- `GET /api/ai/backtest/{symbol}?interval=15min&cost_bps=2`: legacy single-split research test.
- `GET /api/ai/walk-forward/{symbol}?interval=15min&cost_bps=4`: multi-family expanding-window walk-forward evaluation.
- `GET /api/ai/signal/{symbol}?interval=15min&cost_bps=4`: latest-closed-candle signal filtered by walk-forward quality gates.

Supported candle intervals: `1min`, `5min`, `15min`, `30min`, `1h`, `4h`, `1day`. The API caps requested candle history at 5,000 records, matching Twelve Data's documented per-request maximum. Intraday candle timestamps are normalized to UTC and incomplete current candles are excluded from strategy decisions. Walk-forward testing needs at least 360 candles for three test blocks and remains constrained by the data provider's plan and historical depth.

## Important limitations

- Forex/gold quote refresh prioritizes XAUUSD every 5 minutes, EURUSD/GBPUSD/USDJPY every 30 minutes, and four secondary pairs per hour. This is a conservative polling schedule, not a streaming feed; Twelve Data plan limits, service sleep, provider delays and failed requests can still make quotes stale. Each market row displays the age of the last successful provider fetch, separately from the time the app last contacted the API.
- Crypto prices are quoted against USDT, not a guaranteed USD conversion. The displayed value can differ from a broker's USD quote.
- Provider delays, outages, rate limits and regional network restrictions can make prices or candles unavailable. The API isolates a Nobitex catalog failure so forex/gold data can still be returned, and the UI must show unavailable data rather than invent a price.
- The current engine is adaptive rule-based research, not a trained machine-learning model or online self-modifying strategy. It compares trend pullback, Donchian breakout and RSI/Bollinger mean-reversion candidates. Candidate selection now uses a risk-adjusted score; trend pullbacks require a touch-and-reclaim of the fast EMA, and mean reversion is blocked in strong EMA trend regimes. Parameters are selected on earlier candles and tested on later, non-overlapping walk-forward blocks. The score and historical results are not a probability of profit; small samples, market regime changes and imperfect candle data can still create misleading results.
- Walk-forward costs are an estimated round-trip basis-point deduction, not a broker-specific spread/commission/slippage/swap model. A positive backtest is not a guarantee or authorization to trade.
- The scanner can optionally run every 30 minutes while the PWA is open in the foreground; iOS/browser background suspension means it is not a guaranteed 24/7 service. Automatic scanning only logs paper signals and never places orders.
- The journal and paper-trade outcomes are local to the current browser/device. Cross-device accounts and cloud journal synchronization are not enabled because a persistent database and authentication service have not yet been provisioned.
- Render free instances may sleep and their local filesystem is not a durable database. Do not store user credentials or promise persistent cloud records on the free ephemeral filesystem.
- MT5 demo journal 4.1 records trades entered manually in the MetaQuotes-Demo account on the user's MT5 mobile app. It does not connect to MT5, verify broker tickets, or place/modify/close orders.
- The MT5 demo journal has separate local storage, CSV export and validated JSON backup/restore. Its records do not sync across devices and can be lost if browser storage is cleared.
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


## Market intelligence 5.0
The research panel combines closed-candle technical context across M5/M15/H1/H4, GDELT headlines, a public economic calendar, selected cross-market correlations and ATR scenario levels. Scanner signals are paused around high/medium calendar events; if the calendar provider is unavailable, the scanner returns WAIT. Forecasts can be recorded and evaluated after four hours. Scores are heuristic, not calibrated probabilities. No live trading is enabled.


## Demo order workflow 5.1
Eligible scanner results can be handed to the MT5 demo order desk only when the walk-forward gate passes, the economic calendar is available and no risk window is active, and reference reward/risk is at least 1.5:1. The app prepares a copyable ticket but does not submit orders. Verify the exact broker symbol, live MT5 quote, contract details, margin, stop and target in the MetaTrader 5 mobile terminal. Use 0.01 lots only in this initial stage. After execution, record the actual fill price and unique MT5 ticket number and explicitly confirm execution to create the journal record. Maximum two open journal trades and one per symbol. This is manual execution, not a broker integration. Direct Python order routing requires a running MetaTrader 5 terminal; no such terminal is hosted by the current Render API.


The order ticket includes an iPhone-specific checklist: verify MetaQuotes-Demo account, confirm the exact broker symbol, use the fixed 0.01-lot demo size, set stop/target in MT5, then record the actual fill and ticket.
