import unittest
from unittest.mock import patch

from fastapi import HTTPException

from backend import main


class IndicatorTests(unittest.TestCase):
    def test_ema(self):
        self.assertAlmostEqual(main.ema([1, 2, 3, 4, 5], 3), 4.0)

    def test_rsi_flat_market_is_neutral(self):
        self.assertEqual(main.rsi([10.0] * 20), 50.0)

    def test_rsi_all_gains_is_100(self):
        self.assertEqual(main.rsi([float(i) for i in range(20)]), 100.0)

    def test_atr_uses_true_range(self):
        candles = [
            {"high": 12, "low": 9, "close": 10},
            {"high": 14, "low": 10, "close": 13},
            {"high": 15, "low": 12, "close": 14},
        ]
        self.assertAlmostEqual(main.atr(candles, period=2), 3.5)



    def test_ai_status_keeps_live_trading_disabled(self):
        result = main.ai_status()
        self.assertFalse(result["live_trading_enabled"])
        self.assertFalse(result["machine_learning_model"])
        self.assertEqual(result["status"], "research_only")

    def test_adaptive_backtest_reports_separate_out_of_sample_metrics(self):
        candles = []
        price = 100.0
        for index in range(260):
            previous = price
            price += 0.25 if (index // 18) % 2 == 0 else -0.18
            candles.append({
                "datetime": str(index),
                "open": previous,
                "high": max(previous, price) + 0.4,
                "low": min(previous, price) - 0.4,
                "close": price
            })
        with patch.object(main, "get_candles", return_value=candles):
            result = main.adaptive_backtest("TEST", "15min")
        self.assertIn("train_metrics", result)
        self.assertIn("out_of_sample_metrics", result)
        self.assertFalse(result["live_trading_enabled"])
        self.assertEqual(result["candles"], 260)

class MarketResilienceTests(unittest.TestCase):
    def test_crypto_provider_failure_does_not_hide_forex_catalog(self):
        cached = {
            "XAUUSD": {
                "price": 2300.0,
                "updated_at": 1700000000,
                "status": "available",
                "error": None,
            }
        }
        with patch.object(main, "crypto_catalog", side_effect=HTTPException(503, "Nobitex unavailable")), \
             patch.object(main, "refresh_forex_prices"), \
             patch.object(main, "FOREX_PRICE_CACHE", cached), \
             patch.object(main, "TWELVEDATA_API_KEY", "test-key"):
            result = main.markets()

        self.assertEqual(result["crypto_count"], 0)
        self.assertGreater(result["forex_count"], 0)
        self.assertEqual(result["provider_errors"]["nobitex"], "Nobitex unavailable")
        gold = next(item for item in result["markets"] if item["symbol"] == "XAUUSD")
        self.assertEqual(gold["price"], 2300.0)

    def test_forex_refresh_prioritizes_gold_and_respects_per_group_intervals(self):
        with patch.object(main, "TWELVEDATA_API_KEY", "test-key"), \
             patch.object(main, "FOREX_GOLD_NEXT_REFRESH", 0), \
             patch.object(main, "FOREX_MAJOR_NEXT_REFRESH", 0), \
             patch.object(main, "FOREX_ROTATION_NEXT_REFRESH", 0), \
             patch.object(main, "FOREX_ROTATION_INDEX", 0), \
             patch.object(main, "FOREX_PRICE_CACHE", {}), \
             patch.object(main.time, "time", return_value=1000), \
             patch.object(main, "get_json", return_value={"price": "1.25"}) as request:
            main.refresh_forex_prices()
            self.assertEqual(request.call_count, 8)
            self.assertIn("XAUUSD", main.FOREX_PRICE_CACHE)
            self.assertIn("EURUSD", main.FOREX_PRICE_CACHE)
            main.refresh_forex_prices()
            self.assertEqual(request.call_count, 8)

        # At five minutes, only gold is refreshed; major FX and rotation stay inside their intervals.
        with patch.object(main, "TWELVEDATA_API_KEY", "test-key"), \
             patch.object(main, "FOREX_GOLD_NEXT_REFRESH", 1300), \
             patch.object(main, "FOREX_MAJOR_NEXT_REFRESH", 2800), \
             patch.object(main, "FOREX_ROTATION_NEXT_REFRESH", 4600), \
             patch.object(main, "FOREX_ROTATION_INDEX", 4), \
             patch.object(main, "FOREX_PRICE_CACHE", {}), \
             patch.object(main.time, "time", return_value=1600), \
             patch.object(main, "get_json", return_value={"price": "1.25"}) as request:
            main.refresh_forex_prices()
            self.assertEqual(request.call_count, 1)

    def test_market_catalog_exposes_quote_age_and_refresh_interval(self):
        cached = {
            "XAUUSD": {
                "price": 3606.0,
                "updated_at": 1000,
                "status": "available",
                "error": None,
            }
        }
        with patch.object(main, "crypto_catalog", return_value=[]), \
             patch.object(main, "refresh_forex_prices"), \
             patch.object(main, "FOREX_PRICE_CACHE", cached), \
             patch.object(main, "TWELVEDATA_API_KEY", "test-key"), \
             patch.object(main.time, "time", return_value=1300):
            result = main.markets()
        gold = next(item for item in result["markets"] if item["symbol"] == "XAUUSD")
        self.assertEqual(gold["age_seconds"], 300)
        self.assertEqual(gold["refresh_interval_seconds"], 300)
        self.assertEqual(gold["status"], "available")
        self.assertEqual(result["server_time"], 1300)

    def test_health_never_enables_live_orders(self):
        result = main.health()
        self.assertFalse(result["live_orders"])
        self.assertEqual(result["version"], "2.2.0")


if __name__ == "__main__":
    unittest.main()


class WalkForwardStrategyTests(unittest.TestCase):
    @staticmethod
    def sample_candles(count=420):
        import math
        candles = []
        price = 2000.0
        for i in range(count):
            drift = 0.12 if (i // 35) % 2 == 0 else -0.10
            wave = math.sin(i / 4.0) * 0.8
            close = price + drift + wave
            high = max(price, close) + 0.7
            low = min(price, close) - 0.7
            candles.append({
                "datetime": str(i), "open": price,
                "high": high, "low": low, "close": close
            })
            price = close
        return candles

    def test_walk_forward_has_separate_future_folds_and_no_live_execution(self):
        from backend.strategy_engine import walk_forward
        result = walk_forward(self.sample_candles())
        self.assertEqual(result["method"], "expanding_window_walk_forward")
        self.assertGreaterEqual(result["folds"], 3)
        self.assertEqual(len(result["fold_results"]), result["folds"])
        self.assertFalse(result["live_trading_enabled"])
        for fold in result["fold_results"]:
            self.assertLess(fold["train_end_index"], fold["test_end_index"])
            self.assertIn(fold["selected_strategy"], {
                "trend_pullback", "donchian_breakout", "rsi_bollinger_reversion"
            })

    def test_walk_forward_rejects_too_few_out_of_sample_trades(self):
        from backend.strategy_engine import walk_forward
        fake_metrics = {
            "trades": 4, "win_rate": 75.0, "net_r": 1.0,
            "profit_factor": 2.0, "expectancy_r": 0.25,
            "max_drawdown_r": 1.0, "sharpe_per_trade": 0.5,
            "gross_profit_r": 4.0, "gross_loss_r": 2.0,
            "win_count": 3, "loss_count": 1,
            "trade_r_values": [0.5, 0.5, 0.5, -0.5]
        }
        with patch("backend.strategy_engine._simulate", return_value=fake_metrics):
            result = walk_forward(self.sample_candles())
        self.assertEqual(result["test_trades"], 16)
        self.assertFalse(result["paper_test_eligible"])
        self.assertEqual(result["positive_test_folds"], result["folds"])

    def test_walk_forward_rejects_short_history(self):
        from backend.strategy_engine import walk_forward
        with self.assertRaises(ValueError):
            walk_forward(self.sample_candles(200))

    def test_higher_cost_cannot_improve_same_strategy_net_result(self):
        from backend.strategy_engine import _candidates, _simulate
        candles = self.sample_candles()
        config = _candidates()[0]
        low_cost = _simulate(candles, 180, 420, config, cost_bps=1)
        high_cost = _simulate(candles, 180, 420, config, cost_bps=20)
        self.assertLessEqual(high_cost["net_r"], low_cost["net_r"])


    def test_unclosed_intraday_candle_is_removed(self):
        from datetime import datetime, timezone
        from backend.main import closed_candles
        candles = [
            {"datetime":"2026-12-24 10:00:00"},
            {"datetime":"2026-12-24 10:15:00"}
        ]
        now = datetime(2026,12,24,10,15,30,tzinfo=timezone.utc)
        self.assertEqual(len(closed_candles(candles,"15min",now)),1)

    def test_stop_gap_uses_worse_open_fill(self):
        from backend.strategy_engine import _resolve_exit
        fill, reason = _resolve_exit("BUY", {"open": 98.0, "high": 101.0, "low": 97.0}, 99.0, 104.0)
        self.assertEqual(fill, 98.0)
        self.assertEqual(reason, "stop_gap")

    def test_precomputed_indicators_match_reference_calculations(self):
        from backend.strategy_engine import _candidates, _prepare
        candles = self.sample_candles()
        config = _candidates()[0]
        prepared = _prepare(candles, config)
        index = 300
        closes = [bar["close"] for bar in candles[:index+1]]
        self.assertAlmostEqual(prepared["ema"][20][index], main.ema(closes, 20), places=8)
        self.assertAlmostEqual(prepared["rsi"][index], main.rsi(closes), places=8)
        self.assertAlmostEqual(prepared["atr"][index], main.atr(candles[:index+1]), places=8)

    def test_trend_pullback_requires_touch_and_reclaim_of_fast_ema(self):
        from backend.strategy_engine import _candidates, _signal
        config = _candidates()[0]
        candles = [{"open":100.0,"high":102.0,"low":99.0,"close":101.0} for _ in range(70)]
        prepared = {
            "closes":[101.0]*70,
            "ema":{8:[100.0]*70,34:[99.0]*70},
            "rsi":[55.0]*70,
            "atr":[1.0]*70,
            "bands":{}
        }
        direction, _ = _signal(candles,69,config,prepared)
        self.assertEqual(direction,"BUY")
        candles[69]["low"] = 100.5
        direction, _ = _signal(candles,69,config,prepared)
        self.assertIsNone(direction)

    def test_mean_reversion_is_blocked_in_strong_trend_regime(self):
        from backend.strategy_engine import _candidates, _signal
        config = next(c for c in _candidates() if c["family"]=="rsi_bollinger_reversion")
        candles = [{"open":90.0,"high":91.0,"low":88.0,"close":89.0} for _ in range(70)]
        prepared = {
            "closes":[89.0]*70,
            "ema":{20:[105.0]*70,50:[100.0]*70},
            "rsi":[20.0]*70,
            "atr":[1.0]*70,
            "bands":{(20,config["band_dev"]):([90.0]*70,[110.0]*70)}
        }
        direction, volatility = _signal(candles,69,config,prepared)
        self.assertIsNone(direction)
        self.assertEqual(volatility,1.0)

    def test_strategy_signal_returns_two_targets_and_explicit_exit_rules(self):
        from backend.strategy_engine import strategy_signal
        params = {"family": "trend_pullback", "stop_atr": 1.5, "target_r": 2.0}
        research = {
            "fold_results": [{"parameters": params}],
            "paper_test_eligible": True, "folds": 3, "test_trades": 25,
            "test_win_rate": 56.0, "test_profit_factor": 1.4,
            "test_net_r": 4.0, "test_max_drawdown_r": 2.0,
            "positive_test_fold_ratio": 0.67
        }
        candles = [{"close": 2000.0, "datetime": "2026-12-28 10:00:00"}] * 400
        with patch("backend.strategy_engine.walk_forward", return_value=research), \
             patch("backend.strategy_engine._signal", return_value=("BUY", 2.0)), \
             patch("backend.strategy_engine._prepare", return_value={}):
            result = strategy_signal(candles)
        self.assertEqual(result["entry_reference"], 2000.0)
        self.assertEqual(result["stop_loss"], 1997.0)
        self.assertEqual(result["take_profit_1"], 2003.0)
        self.assertEqual(result["take_profit_2"], 2006.0)
        self.assertEqual(result["take_profit"], result["take_profit_2"])
        self.assertEqual(result["exit_plan"]["time_stop_bars"], 24)
        self.assertFalse(result["live_trading_enabled"])

    def test_strategy_signal_never_enables_live_orders(self):
        from backend.strategy_engine import strategy_signal
        result = strategy_signal(self.sample_candles())
        self.assertIn(result["direction"], {"BUY", "SELL", "WAIT"})
        self.assertFalse(result["live_trading_enabled"])
        self.assertIn("walk_forward", result)


class DemoScannerSafetyTests(unittest.TestCase):

    def test_scanner_reanchors_levels_to_fresh_provider_quote(self):
        from datetime import datetime, timedelta, timezone
        from backend.main import _validate_and_anchor_signal_quote
        now = datetime.now(timezone.utc)
        candle_time = (now - timedelta(minutes=15, seconds=20)).strftime("%Y-%m-%d %H:%M:%S")
        history = [{"datetime": candle_time, "close": 3600.0}]
        signal = {
            "direction": "BUY", "entry_reference": 3600.0,
            "risk_distance": 3.0, "parameters": {"target_r": 2.0},
            "reason": "test"
        }
        with patch.object(main, "quote", return_value={
            "price": 3600.5, "source": "Twelve Data", "age_seconds": None
        }):
            result = _validate_and_anchor_signal_quote(signal, history, "XAUUSD", "15min")
        self.assertEqual(result["direction"], "BUY")
        self.assertEqual(result["entry_reference"], 3600.5)
        self.assertEqual(result["stop_loss"], 3597.5)
        self.assertEqual(result["take_profit_1"], 3603.5)
        self.assertEqual(result["take_profit_2"], 3606.5)
        self.assertEqual(result["quote_validation"]["status"], "accepted")
        self.assertEqual(result["entry_reference_basis"], "fresh_provider_quote_response_not_broker_tick")

    def test_scanner_blocks_stale_provider_quote(self):
        from datetime import datetime, timedelta, timezone
        from backend.main import _validate_and_anchor_signal_quote
        candle_time = (datetime.now(timezone.utc) - timedelta(minutes=15, seconds=20)).strftime("%Y-%m-%d %H:%M:%S")
        history = [{"datetime": candle_time, "close": 3600.0}]
        signal = {"direction": "BUY", "risk_distance": 3.0, "parameters": {"target_r": 2.0}}
        with patch.object(main, "quote", return_value={
            "price": 3600.5, "source": "Nobitex", "age_seconds": 45
        }):
            result = _validate_and_anchor_signal_quote(signal, history, "XAUUSD", "15min")
        self.assertEqual(result["direction"], "WAIT")
        self.assertEqual(result["quote_validation"]["reason"], "fresh_quote_unavailable")

    def test_scanner_blocks_large_quote_drift(self):
        from datetime import datetime, timedelta, timezone
        from backend.main import _validate_and_anchor_signal_quote
        candle_time = (datetime.now(timezone.utc) - timedelta(minutes=15, seconds=20)).strftime("%Y-%m-%d %H:%M:%S")
        history = [{"datetime": candle_time, "close": 3600.0}]
        signal = {"direction": "BUY", "risk_distance": 3.0, "parameters": {"target_r": 2.0}}
        with patch.object(main, "quote", return_value={
            "price": 3602.0, "source": "Twelve Data", "age_seconds": None
        }):
            result = _validate_and_anchor_signal_quote(signal, history, "XAUUSD", "15min")
        self.assertEqual(result["direction"], "WAIT")
        self.assertEqual(result["quote_validation"]["reason"], "price_drift_exceeded")

    def test_scanner_blocks_buy_when_economic_calendar_is_unavailable(self):
        signal = {
            "direction": "BUY", "entry_reference": 2000.0, "stop_loss": 1990.0,
            "take_profit": 2020.0, "paper_test_eligible": True, "reason": "test"
        }
        with patch.object(main, "get_candles", return_value=[]):
            with patch.object(main, "strategy_signal", return_value=signal):
                with patch.object(main, "economic_calendar", return_value={
                    "status": "UNAVAILABLE", "active_risk_events": [], "error": "provider down"
                }):
                    result = main.ai_signal_endpoint("XAUUSD")
        self.assertEqual(result["direction"], "WAIT")
        self.assertTrue(result["news_filter"]["blocked"])
        self.assertEqual(result["news_filter"]["status"], "unavailable")
        self.assertEqual(result["original_direction"], "BUY")


class MarketIntelligenceTests(unittest.TestCase):
    @staticmethod
    def sample_candles(count=220):
        candles = []
        price = 100.0
        for i in range(count):
            previous = price
            price += 0.2
            candles.append({
                "datetime": str(i), "open": previous, "high": price + 0.1,
                "low": previous - 0.1, "close": price, "volume": 100 + i
            })
        return candles

    def test_technical_context_reports_full_indicator_set(self):
        from backend.market_intelligence import technical
        result = technical(self.sample_candles())
        self.assertEqual(result["direction"], "BULLISH")
        self.assertIsNotNone(result["ema20"])
        self.assertIsNotNone(result["ema50"])
        self.assertIsNotNone(result["rsi14"])
        self.assertIsNotNone(result["macd"])
        self.assertIsNotNone(result["bollinger"])
        self.assertIsNotNone(result["adx14"])
        self.assertIsNotNone(result["volume"])
        self.assertLess(result["support_20"], result["resistance_20"])

    def test_combined_intelligence_uses_four_timeframes_and_never_places_orders(self):
        from backend.market_intelligence import build_intelligence
        news = {"provider": "GDELT", "article_count": 0, "sentiment": "UNAVAILABLE",
                "sentiment_hint_score": 0, "articles": []}
        calendar = {"provider": "test", "events": [], "active_risk_events": [],
                    "trade_pause_recommended": False}
        loader = lambda symbol, interval, count: self.sample_candles()
        with patch("backend.market_intelligence.news", return_value=news):
            with patch("backend.market_intelligence.calendar", return_value=calendar):
                with patch("backend.market_intelligence.cross_market", return_value=[]):
                    result = build_intelligence("XAUUSD", loader)
        self.assertEqual(set(result["timeframes"].keys()), {"5min", "15min", "1h", "4h"})
        self.assertIn(result["directional_bias"], {"BULLISH", "BEARISH", "NEUTRAL"})
        self.assertIn("not probability", result["score_scale"])
        self.assertFalse(result["live_orders"])
        self.assertFalse(result["trade_filter"]["live_orders"])

    def test_gold_and_crypto_use_usd_calendar_not_invalid_asset_currency(self):
        from backend.market_intelligence import currencies
        self.assertEqual(currencies("XAUUSD"), ["USD"])
        self.assertEqual(currencies("BTCUSD"), ["USD"])
        self.assertEqual(currencies("EURUSD"), ["EUR", "USD"])

    def test_high_impact_calendar_event_blocks_research_signal(self):
        from backend.market_intelligence import build_intelligence
        news = {"provider": "GDELT", "article_count": 0, "sentiment": "UNAVAILABLE",
                "sentiment_hint_score": 0, "articles": []}
        calendar = {"provider": "test", "events": [], "active_risk_events": [{"title": "CPI"}],
                    "trade_pause_recommended": True}
        loader = lambda symbol, interval, count: self.sample_candles()
        with patch("backend.market_intelligence.news", return_value=news):
            with patch("backend.market_intelligence.calendar", return_value=calendar):
                with patch("backend.market_intelligence.cross_market", return_value=[]):
                    result = build_intelligence("XAUUSD", loader)
        self.assertTrue(result["trade_filter"]["news_pause"])
        self.assertFalse(result["trade_filter"]["allow_research_signal"])


class MultiTimeframeConfirmationTests(unittest.TestCase):
    def test_requires_all_three_timeframes_to_match_signal_direction(self):
        with patch.object(main, "cached", side_effect=lambda key, loader, seconds=60: loader()), \\
             patch.object(main, "get_candles", return_value=[{"close": 1.0}]), \\
             patch.object(main, "market_technical", side_effect=[
                 {"direction": "BULLISH", "score": 4, "last_price": 1.0},
                 {"direction": "BULLISH", "score": 5, "last_price": 1.0},
                 {"direction": "BULLISH", "score": 3, "last_price": 1.0}
             ]):
            result = main._multi_timeframe_confirmation("XAUUSD", "BUY")
        self.assertTrue(result["confirmed"])
        self.assertEqual(result["status"], "confirmed")
        self.assertEqual(set(result["timeframes"]), {"15min", "1h", "4h"})

    def test_blocks_when_higher_timeframe_conflicts(self):
        with patch.object(main, "cached", side_effect=lambda key, loader, seconds=60: loader()), \\
             patch.object(main, "get_candles", return_value=[{"close": 1.0}]), \\
             patch.object(main, "market_technical", side_effect=[
                 {"direction": "BULLISH", "score": 4},
                 {"direction": "BULLISH", "score": 5},
                 {"direction": "BEARISH", "score": -4}
             ]):
            result = main._multi_timeframe_confirmation("XAUUSD", "BUY")
        self.assertFalse(result["confirmed"])
        self.assertEqual(result["status"], "blocked")
        self.assertTrue(result["reasons"])

    def test_blocks_when_any_timeframe_data_is_unavailable(self):
        with patch.object(main, "cached", side_effect=lambda key, loader, seconds=60: loader()), \\
             patch.object(main, "get_candles", side_effect=[
                 [{"close": 1.0}], [{"close": 1.0}], HTTPException(503, "unavailable")
             ]), \\
             patch.object(main, "market_technical", return_value={"direction": "BULLISH", "score": 4}):
            result = main._multi_timeframe_confirmation("XAUUSD", "BUY")
        self.assertFalse(result["confirmed"])
        self.assertEqual(result["timeframes"]["4h"]["direction"], "UNAVAILABLE")
