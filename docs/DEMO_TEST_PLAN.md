# MT5 Demo Test Plan

## Current mode

- Account server: MetaQuotes-Demo.
- The PWA is a manual journal and research dashboard only.
- It does not authenticate to MT5, read account balance, verify order tickets, or submit, modify, or close orders.
- Do not enter the MT5 password in the PWA or in GitHub.
- The account login is deliberately not stored in the public repository.

## Manual test loop

1. Confirm MT5 mobile is connected to the MetaQuotes-Demo server.
2. Check the exact instrument name shown by the broker. Some demo servers use suffixes; enter the exact symbol in the journal field.
3. Place a demo order in MT5 itself. Check contract size, minimum volume, volume step, trading hours, margin and stop-distance rules shown by MT5.
4. Start with the smallest allowed demo volume. The journal defaults to 0.01 lots, but the MT5 order ticket is authoritative.
5. Set a stop loss before submitting the demo order. Record the actual filled entry, direction, volume, stop and target in the PWA.
6. Record the MT5 ticket number if available.
7. When the position is closed in MT5, read the actual exit and net profit/loss from MT5 History. Enter them in the PWA and choose the exit reason.
8. Export both CSV and JSON backups regularly. Browser storage is local to this device and is not cloud-synchronized.

## What the report means

- R is calculated from entry-to-exit price movement divided by the original entry-to-stop distance.
- Net P/L is copied manually from MT5 History and is the broker-reported figure.
- R does not include spread, commission, swap, slippage or contract-value conversion.
- Profit factor, expectancy and drawdown are calculated from the recorded price-based R series. They are research statistics, not a forecast.

## Evaluation gate before any live-account discussion

- At least 100 completed demo trades, not 100 signals.
- Preserve each trade's strategy and timeframe labels.
- Evaluate the complete sample and a later untouched forward sample separately.
- Review net broker P/L, expectancy, profit factor, maximum drawdown, losing streaks, and performance by symbol and strategy.
- Do not select a strategy from win rate alone.
- No positive result in a demo sample guarantees future performance.

## Automation requirements

Automated MT5 order execution is intentionally out of scope for this free, phone-only phase. It requires a running MT5 desktop terminal, an authenticated and restricted bridge, persistent server-side state, monitoring, and explicit demo-account verification. A mobile MT5 app alone cannot host the required Expert Advisor or provide a continuously running terminal. Do not purchase a VPS until the user explicitly chooses to do so.
