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

    def test_health_never_enables_live_orders(self):
        result = main.health()
        self.assertFalse(result["live_orders"])
        self.assertEqual(result["version"], "1.6.0")


if __name__ == "__main__":
    unittest.main()
