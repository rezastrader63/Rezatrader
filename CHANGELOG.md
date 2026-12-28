# Changelog

## Reza Trader 4.1 candidate

- Added a separate manual MetaTrader 5 demo-trade journal for trades the user has actually placed in MT5.
- Records symbol, direction, volume, actual entry, stop, target, optional MT5 ticket, exit price, R-multiple, and optional broker-reported net P/L.
- Shows win rate, expectancy, profit factor, maximum drawdown in R, net price-movement R, and broker-entered net P/L.
- Captures timeframe, strategy label, account currency, optional MT5 ticket, and close reason.
- Supports CSV export, JSON backup/restore with validation and duplicate-safe merge, and individual record deletion.
- Keeps broker execution disabled: the form records trades only and never sends orders.
- Uses a separate local-storage key so the existing research journal is preserved.
- PWA cache and asset versions bumped to 4.1.

## Reza Trader 4.0 research features

- Multi-strategy research engine: trend pullback, Donchian breakout, and RSI/Bollinger mean reversion.
- Expanding-window walk-forward validation with separate future test blocks.
- Historical research uses up to 5,000 intraday candles; incomplete current candles are excluded and intraday timestamps are normalized to UTC.
- Conservative backtest fills: next-candle-open entries, stop-first handling when both levels are touched, and adverse stop-gap fills.
- Risk-adjusted strategy selection penalizes drawdown; trend-pullback entries require a fast-EMA touch and reclaim; mean-reversion entries are filtered out in strong trends.
- Research-filtered signals require at least 20 out-of-sample trades, positive net R, profit factor of at least 1.2, combined drawdown no greater than 5R, and at least 60% positive test folds; otherwise the scanner returns WAIT.
- Optional 30-minute foreground scanner for up to four watchlist symbols. Actionable signals are saved as local paper trades only.
- Paper-trade tracking resolves stop, target, or 24-bar time exits and deducts the configured estimated round-trip cost.
- Journal includes paper results, performance summary, CSV export, and JSON backup/restore.
- Risk calculator supports position sizing only when the user enters the broker's actual contract value per price unit.
- Forex refresh prioritizes XAUUSD, EURUSD, GBPUSD and USDJPY every 15 minutes; secondary pairs rotate hourly to reserve provider credits.
- API version 2.0.0.

### Explicit limitations

- This is adaptive rule-based research, not a trained machine-learning model.
- No broker connection, live orders, or autonomous strategy promotion is enabled.
- MT5 demo trades in 4.1 are entered and closed manually in the journal; no direct MT5 connection exists.
- Paper journal and outcomes are local to the current device; JSON backup/restore is manual, not cloud sync.
- Auto scanning runs only while the PWA is open in the foreground and is not a guaranteed 24/7 service.
- Costs are estimates, not a broker-specific spread, commission, slippage, or swap model.
- Results are not a guarantee of future performance.


## 4.2 candidate · Market quote freshness

- Prioritize XAUUSD provider refresh every 5 minutes; refresh EURUSD, GBPUSD and USDJPY every 30 minutes; retain hourly rotation for four secondary pairs.
- Return server time, last successful provider timestamp, quote age, per-symbol refresh interval and stale status from the market catalog.
- Show the actual age of the provider quote separately from the time the app received an API response; stale quotes are visibly labeled.
- This remains a delayed polling reference feed, not broker streaming or a direct MT5 quote connection. Provider quotas and outages still apply.


## 4.4.0
- Added a research-only market intelligence endpoint combining M15/H1 technical context with GDELT headlines from the previous 24 hours.
- Added transparent heuristic directional scoring, timeframe agreement, support/resistance context, and headline sentiment hints.
- Clearly labels the score as non-probabilistic; no broker execution or live orders.
- News coverage and headline sentiment are incomplete and are not a substitute for an official economic calendar.


## 5.0.0
- Unified the market intelligence view across M5, M15, H1 and H4.
- Added EMA 9/20/50/200, RSI, MACD, Bollinger Bands, ADX, ATR, stochastic context, support/resistance, pivot, Fibonacci levels, candle-pattern hints and volume when supplied by the feed.
- Added GDELT headlines and a public high/medium-impact economic calendar for USD, EUR, GBP, JPY, AUD, NZD, CAD, CHF and CNY.
- Added an economic-news pause filter to scanner signals; if the calendar cannot be reached, scanner output is conservatively set to WAIT.
- Added cached one-hour cross-market correlation context for selected major instruments.
- Added four-hour forecast journaling and later evaluation against the current quote. Accuracy is only descriptive until a large sample accumulates.
- Preserved walk-forward backtesting, paper-trade journaling and manual risk sizing. No live orders or broker connection.


## 5.1.0
- Added a guarded demo-order preparation handoff from eligible scanner signals.
- Requires a passed walk-forward research gate, an available economic calendar with no active pause, and at least 1.5:1 reference reward/risk before preparing a ticket.
- Added MT5 demo order preview and copyable order instructions. Broker execution price must be read from MT5, not copied from the independent Twelve Data feed.
- Added manual execution confirmation and mandatory MT5 ticket number before journaling an opened demo position.
- Limited this initial demo workflow to 0.01 lots, two open journal positions total, and one open position per symbol.
- Improved safety: unavailable economic calendar data now blocks scanner BUY/SELL output and returns WAIT.
- No MT5 terminal bridge, broker order transmission, background execution, or live trading was added.


## 5.2.0
- Added a four-step iPhone MetaTrader 5 demo execution checklist to the prepared order ticket.
- Bumped the PWA asset cache to ensure the new order workflow and instructions replace older installed files.
