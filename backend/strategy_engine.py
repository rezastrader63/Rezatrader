"""Research-only multi-strategy walk-forward engine.

Signals use closed candles only; entries occur at the next candle open.
No broker integration or order execution exists in this module.
"""
from math import sqrt, isfinite


def _ema(values, period):
    if len(values) < period:
        return None
    alpha = 2.0 / (period + 1.0)
    value = sum(values[:period]) / period
    for item in values[period:]:
        value = alpha * item + (1.0 - alpha) * value
    return value


def _rsi(values, period=14):
    if len(values) <= period:
        return None
    changes = [values[i] - values[i - 1] for i in range(1, len(values))]
    window = changes[-period:]
    gains = sum(max(x, 0.0) for x in window) / period
    losses = sum(max(-x, 0.0) for x in window) / period
    if losses == 0:
        return 50.0 if gains == 0 else 100.0
    return 100.0 - 100.0 / (1.0 + gains / losses)


def _atr(candles, period=14):
    if len(candles) <= period:
        return None
    ranges = []
    for i in range(1, len(candles)):
        bar = candles[i]
        prev_close = candles[i - 1]["close"]
        ranges.append(max(
            bar["high"] - bar["low"],
            abs(bar["high"] - prev_close),
            abs(bar["low"] - prev_close)
        ))
    return sum(ranges[-period:]) / period


def _bollinger(values, period=20, deviations=2.0):
    window = values[-period:]
    if len(window) < period:
        return None, None
    mean = sum(window) / period
    variance = sum((x - mean) ** 2 for x in window) / period
    width = deviations * sqrt(variance)
    return mean - width, mean + width


def _candidates():
    return [
        {"family": "trend_pullback", "fast": 8, "slow": 34, "rsi_low": 48, "rsi_high": 68, "stop_atr": 1.5, "target_r": 2.0},
        {"family": "trend_pullback", "fast": 12, "slow": 48, "rsi_low": 50, "rsi_high": 70, "stop_atr": 1.5, "target_r": 2.0},
        {"family": "trend_pullback", "fast": 20, "slow": 50, "rsi_low": 48, "rsi_high": 66, "stop_atr": 1.6, "target_r": 2.0},
        {"family": "donchian_breakout", "lookback": 20, "trend_filter": True, "stop_atr": 1.5, "target_r": 2.2},
        {"family": "donchian_breakout", "lookback": 30, "trend_filter": False, "stop_atr": 1.7, "target_r": 2.0},
        {"family": "donchian_breakout", "lookback": 40, "trend_filter": True, "stop_atr": 1.6, "target_r": 2.4},
        {"family": "rsi_bollinger_reversion", "rsi_entry": 25, "band_dev": 2.0, "stop_atr": 1.3, "target_r": 1.6},
        {"family": "rsi_bollinger_reversion", "rsi_entry": 30, "band_dev": 2.2, "stop_atr": 1.4, "target_r": 1.7},
        {"family": "rsi_bollinger_reversion", "rsi_entry": 28, "band_dev": 1.8, "stop_atr": 1.5, "target_r": 1.8},
    ]


def _ema_series(values, period):
    result = [None] * len(values)
    if len(values) < period:
        return result
    alpha = 2.0 / (period + 1.0)
    value = sum(values[:period]) / period
    result[period-1] = value
    for i in range(period, len(values)):
        value = alpha * values[i] + (1.0-alpha) * value
        result[i] = value
    return result


def _prepare(candles, config):
    """Precompute rolling indicators once per candidate instead of per bar."""
    closes = [bar["close"] for bar in candles]
    periods = {20, 50}
    if "fast" in config:
        periods.add(config["fast"])
    if "slow" in config:
        periods.add(config["slow"])
    ema_values = {period: _ema_series(closes, period) for period in periods}

    rsi_values = [None] * len(candles)
    changes = [0.0] + [closes[i]-closes[i-1] for i in range(1, len(closes))]
    for i in range(14, len(closes)):
        window = changes[i-13:i+1]
        gains = sum(max(x, 0.0) for x in window) / 14.0
        losses = sum(max(-x, 0.0) for x in window) / 14.0
        rsi_values[i] = 50.0 if losses == 0 and gains == 0 else (100.0 if losses == 0 else 100.0-100.0/(1.0+gains/losses))

    true_ranges = [0.0] * len(candles)
    for i in range(1, len(candles)):
        bar = candles[i]
        previous = closes[i-1]
        true_ranges[i] = max(bar["high"]-bar["low"], abs(bar["high"]-previous), abs(bar["low"]-previous))
    atr_values = [None] * len(candles)
    for i in range(14, len(candles)):
        atr_values[i] = sum(true_ranges[i-13:i+1]) / 14.0

    bands = {}
    if config["family"] == "rsi_bollinger_reversion":
        period = 20
        deviations = config["band_dev"]
        lower_values = [None] * len(candles)
        upper_values = [None] * len(candles)
        for i in range(period-1, len(candles)):
            window = closes[i-period+1:i+1]
            mean = sum(window) / period
            variance = sum((x-mean)**2 for x in window) / period
            width = deviations * sqrt(variance)
            lower_values[i] = mean-width
            upper_values[i] = mean+width
        bands[(period, deviations)] = (lower_values, upper_values)

    return {"closes": closes, "ema": ema_values, "rsi": rsi_values, "atr": atr_values, "bands": bands}


def _signal(candles, index, config, prepared=None):
    if prepared is None:
        prepared = _prepare(candles, config)
    closes = prepared["closes"]
    last = closes[index]
    momentum = prepared["rsi"][index]
    volatility = prepared["atr"][index]
    if momentum is None or volatility is None or volatility <= 0:
        return None, None

    family = config["family"]
    direction = None
    if family == "trend_pullback":
        fast = prepared["ema"][config["fast"]][index]
        slow = prepared["ema"][config["slow"]][index]
        if fast is None or slow is None:
            return None, None
        if fast > slow and last > fast and config["rsi_low"] < momentum < config["rsi_high"]:
            direction = "BUY"
        elif fast < slow and last < fast and (100-config["rsi_high"]) < momentum < (100-config["rsi_low"]):
            direction = "SELL"
    elif family == "donchian_breakout":
        lookback = config["lookback"]
        if index < lookback + 1:
            return None, None
        prior = candles[index-lookback:index]
        upper = max(bar["high"] for bar in prior)
        lower = min(bar["low"] for bar in prior)
        if last > upper:
            direction = "BUY"
        elif last < lower:
            direction = "SELL"
        if direction and config["trend_filter"]:
            fast = prepared["ema"][20][index]
            slow = prepared["ema"][50][index]
            if fast is None or slow is None or (direction == "BUY" and fast <= slow) or (direction == "SELL" and fast >= slow):
                direction = None
    elif family == "rsi_bollinger_reversion":
        lower, upper = prepared["bands"][(20, config["band_dev"])]
        if lower[index] is None:
            return None, None
        if momentum <= config["rsi_entry"] and last < lower[index]:
            direction = "BUY"
        elif momentum >= 100-config["rsi_entry"] and last > upper[index]:
            direction = "SELL"

    return direction, volatility


def _resolve_exit(direction, bar, stop, target):
    """Conservative OHLC fill model, including adverse gaps through stops."""
    opening = bar["open"]
    if direction == "BUY":
        if opening <= stop:
            return opening, "stop_gap"
        if opening >= target:
            return target, "target_gap"
        if bar["low"] <= stop:
            return stop, "stop"
        if bar["high"] >= target:
            return target, "target"
    else:
        if opening >= stop:
            return opening, "stop_gap"
        if opening <= target:
            return target, "target_gap"
        if bar["high"] >= stop:
            return stop, "stop"
        if bar["low"] <= target:
            return target, "target"
    return None, None


def _simulate(candles, start, end, config, cost_bps=4.0, max_hold=24):
    """Simulate [start, end); next-open entries; conservative stop-first fills."""
    trades = []
    prepared = _prepare(candles, config)
    index = max(start, 55)
    end = min(end, len(candles))
    while index + 1 < end:
        direction, volatility = _signal(candles, index, config, prepared)
        if not direction or not volatility or not isfinite(volatility):
            index += 1
            continue
        entry_index = index + 1
        entry = candles[entry_index]["open"]
        risk = config["stop_atr"] * volatility
        if entry <= 0 or risk <= 0:
            index += 1
            continue
        target_distance = config["target_r"] * risk
        stop = entry - risk if direction == "BUY" else entry + risk
        target = entry + target_distance if direction == "BUY" else entry - target_distance
        last_exit = min(entry_index + max_hold, end - 1)
        exit_price = candles[last_exit]["close"]
        exit_index = last_exit
        reason = "time"
        for j in range(entry_index, last_exit + 1):
            bar = candles[j]
            fill, exit_reason = _resolve_exit(direction, bar, stop, target)
            if fill is not None:
                exit_price, exit_index, reason = fill, j, exit_reason
                break
        gross = exit_price - entry if direction == "BUY" else entry - exit_price
        # cost_bps is the estimated total round-trip cost as bps of notional.
        cost = entry * cost_bps / 10000.0
        result_r = (gross - cost) / risk
        trades.append({
            "r": round(result_r, 6), "direction": direction,
            "entry_index": entry_index, "exit_index": exit_index,
            "exit_reason": reason, "bars_held": exit_index-entry_index+1
        })
        index = exit_index + 1

    values = [trade["r"] for trade in trades]
    if not values:
        return {
            "trades": 0, "win_rate": 0.0, "net_r": 0.0,
            "profit_factor": 0.0, "expectancy_r": 0.0,
            "max_drawdown_r": 0.0, "sharpe_per_trade": 0.0,
            "average_bars_held": 0.0, "gross_profit_r": 0.0, "gross_loss_r": 0.0
        }
    wins = [value for value in values if value > 0]
    losses = [abs(value) for value in values if value < 0]
    equity = peak = drawdown = 0.0
    for value in values:
        equity += value
        peak = max(peak, equity)
        drawdown = max(drawdown, peak-equity)
    mean = sum(values) / len(values)
    variance = sum((value-mean)**2 for value in values) / len(values)
    deviation = sqrt(variance)
    return {
        "trades": len(values),
        "win_rate": round(100.0*len(wins)/len(values), 2),
        "net_r": round(sum(values), 2),
        "profit_factor": round(sum(wins)/sum(losses), 2) if losses else (99.0 if wins else 0.0),
        "expectancy_r": round(mean, 4),
        "max_drawdown_r": round(drawdown, 2),
        "sharpe_per_trade": round(mean/deviation, 3) if deviation else 0.0,
        "average_bars_held": round(sum(t["bars_held"] for t in trades)/len(trades), 1),
        "gross_profit_r": round(sum(wins), 2),
        "gross_loss_r": round(sum(losses), 2)
    }


def walk_forward(candles, cost_bps=4.0, min_train=180, test_window=60):
    """Expanding-window walk-forward: select only on past data, test next block."""
    if len(candles) < min_train + 3*test_window:
        raise ValueError("At least 360 candles are required for three walk-forward test blocks.")
    candidates = _candidates()
    folds = []
    train_end = min_train
    while train_end + 30 <= len(candles):
        test_end = min(train_end + test_window, len(candles))
        ranked = []
        for config in candidates:
            train = _simulate(candles, 0, train_end, config, cost_bps)
            # Avoid selecting a strategy that has no meaningful training sample.
            score = train["net_r"] if train["trades"] >= 5 else -1e9
            ranked.append((score, train["profit_factor"], train["expectancy_r"], config, train))
        ranked.sort(key=lambda item: (item[0], item[1], item[2]), reverse=True)
        _, _, _, selected, train_metrics = ranked[0]
        test_metrics = _simulate(candles, train_end, test_end, selected, cost_bps)
        folds.append({
            "train_end_index": train_end,
            "test_end_index": test_end,
            "selected_strategy": selected["family"],
            "parameters": selected,
            "train_metrics": train_metrics,
            "test_metrics": test_metrics
        })
        if test_end == len(candles):
            break
        train_end = test_end

    all_test_trades = []
    for fold in folds:
        # Aggregate fold-level performance without reusing training trades.
        all_test_trades.append(fold["test_metrics"])
    total_trades = sum(item["trades"] for item in all_test_trades)
    total_net_r = round(sum(item["net_r"] for item in all_test_trades), 2)
    total_wins = sum(item["trades"]*item["win_rate"]/100.0 for item in all_test_trades)
    gross_profit = sum(item.get("gross_profit_r", 0.0) for item in all_test_trades)
    gross_loss = sum(item.get("gross_loss_r", 0.0) for item in all_test_trades)
    combined_profit_factor = gross_profit / gross_loss if gross_loss else (99.0 if gross_profit else 0.0)
    max_fold_drawdown = max((item["max_drawdown_r"] for item in all_test_trades), default=0.0)
    eligible = (
        total_trades >= 8
        and total_net_r > 0
        and combined_profit_factor >= 1.2
        and max_fold_drawdown <= 5
    )
    return {
        "method": "expanding_window_walk_forward",
        "candles": len(candles),
        "folds": len(folds),
        "test_trades": total_trades,
        "test_win_rate": round(100.0*total_wins/total_trades, 2) if total_trades else 0.0,
        "test_net_r": total_net_r,
        "test_profit_factor": round(combined_profit_factor, 2),
        "max_fold_drawdown_r": round(max_fold_drawdown, 2),
        "paper_test_eligible": eligible,
        "fold_results": folds,
        "cost_bps_round_trip": cost_bps,
        "live_trading_enabled": False,
        "warning": "Research only. Results are not a profit probability. Data is limited by provider history and costs are estimates; verify broker spread, commission, slippage and swap before any paper or live execution."
    }



def strategy_signal(candles, cost_bps=4.0):
    """Return a conservative research-filtered signal for the latest closed candle."""
    research = walk_forward(candles, cost_bps=cost_bps)
    if not research["fold_results"]:
        return {"direction": "WAIT", "reason": "No completed walk-forward fold."}
    latest = candles[-1]
    selected = research["fold_results"][-1]["parameters"]
    direction, volatility = _signal(candles, len(candles)-1, selected, _prepare(candles, selected))
    eligible = research["paper_test_eligible"]
    if not eligible:
        direction = None
    if not direction or not volatility:
        direction = "WAIT"
    entry = float(latest["close"])
    risk = selected["stop_atr"] * volatility if volatility else None
    if direction == "BUY":
        stop = entry-risk
        target = entry+selected["target_r"]*risk
    elif direction == "SELL":
        stop = entry+risk
        target = entry-selected["target_r"]*risk
    else:
        stop = target = None
    return {
        "direction": direction,
        "symbol_strategy": selected["family"],
        "parameters": selected,
        "entry_reference": entry if direction != "WAIT" else None,
        "signal_time": latest.get("datetime"),
        "risk_distance": risk if direction != "WAIT" else None,
        "stop_loss": stop,
        "take_profit": target,
        "risk_reward": selected["target_r"] if direction != "WAIT" else None,
        "paper_test_eligible": eligible,
        "walk_forward": {
            "folds": research["folds"],
            "test_trades": research["test_trades"],
            "test_win_rate": research["test_win_rate"],
            "test_profit_factor": research["test_profit_factor"],
            "test_net_r": research["test_net_r"],
            "max_fold_drawdown_r": research["max_fold_drawdown_r"]
        },
        "reason": (
            "Signal from the latest closed candle using the strategy selected before the latest test block."
            if direction != "WAIT" else
            "No entry: either the latest candle has no setup or historical walk-forward quality gates were not met."
        ),
        "live_trading_enabled": False
    }
