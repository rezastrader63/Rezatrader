# Changelog

## Reza Trader 4.0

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
- PWA cache version bumped to 4.0; API version bumped to 2.0.0.

### Explicit limitations

- This is adaptive rule-based research, not a trained machine-learning model.
- No broker connection, live orders, or autonomous strategy promotion is enabled.
- Paper journal and outcomes are local to the current device; JSON backup/restore is manual, not cloud sync.
- Auto scanning runs only while the PWA is open in the foreground and is not a guaranteed 24/7 service.
- Costs are estimates, not a broker-specific spread, commission, slippage, or swap model.
- Results are not a guarantee of future performance.