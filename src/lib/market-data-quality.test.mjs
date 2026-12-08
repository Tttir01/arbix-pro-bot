import test from "node:test";
import assert from "node:assert/strict";
import { summarizeMarketDataQuality } from "./market-data-quality.ts";

const coinCount = 8;
const observedAtMs = Date.UTC(2026, 11, 8, 12, 0, 0);

test("market quality counts absent quotes as estimates and never marks LIVE-ready", () => {
  const quality = summarizeMarketDataQuality({
    coinCount,
    wallexStableQuoteObserved: false,
    wallexCoinIrtQuoteCount: 0,
    wallexCoinUsdtQuoteCount: 0,
    nobitexStableQuoteObserved: false,
    nobitexCoinIrtQuoteCount: 0,
    nobitexCoinUsdtQuoteCount: 0,
    globalReferenceQuoteCount: 0,
    observedAtMs,
  });

  assert.equal(quality.observedExchangeQuoteCount, 0);
  assert.equal(quality.expectedExchangeQuoteCount, 34);
  assert.equal(quality.observedGlobalReferenceQuoteCount, 0);
  assert.equal(quality.expectedGlobalReferenceQuoteCount, 8);
  assert.equal(quality.estimatedQuoteCount, 42);
  assert.equal(quality.wallexStableQuoteObserved, false);
  assert.equal(quality.nobitexStableQuoteObserved, false);
  assert.equal(quality.orderBookDepth, "MODELED_ESTIMATE");
  assert.equal(quality.sourceTimestampVerified, false);
  assert.equal(quality.liveExecutionEligible, false);
});

test("even full ticker quote coverage is not verified L2 or LIVE execution readiness", () => {
  const quality = summarizeMarketDataQuality({
    coinCount,
    wallexStableQuoteObserved: true,
    wallexCoinIrtQuoteCount: coinCount,
    wallexCoinUsdtQuoteCount: coinCount,
    nobitexStableQuoteObserved: true,
    nobitexCoinIrtQuoteCount: coinCount,
    nobitexCoinUsdtQuoteCount: coinCount,
    globalReferenceQuoteCount: coinCount,
    observedAtMs,
  });

  assert.equal(quality.observedExchangeQuoteCount, quality.expectedExchangeQuoteCount);
  assert.equal(quality.observedGlobalReferenceQuoteCount, quality.expectedGlobalReferenceQuoteCount);
  assert.equal(quality.estimatedQuoteCount, 0);
  assert.equal(quality.orderBookDepth, "MODELED_ESTIMATE");
  assert.equal(quality.sourceTimestampVerified, false);
  assert.equal(quality.liveExecutionEligible, false);
});

test("market coverage counts are bounded to supported instruments", () => {
  const quality = summarizeMarketDataQuality({
    coinCount,
    wallexStableQuoteObserved: true,
    wallexCoinIrtQuoteCount: 500,
    wallexCoinUsdtQuoteCount: Number.NaN,
    nobitexStableQuoteObserved: true,
    nobitexCoinIrtQuoteCount: -4,
    nobitexCoinUsdtQuoteCount: 1.9,
    globalReferenceQuoteCount: 99,
    observedAtMs,
  });

  assert.equal(quality.observedExchangeQuoteCount, 11);
  assert.equal(quality.observedGlobalReferenceQuoteCount, coinCount);
  assert.equal(quality.estimatedQuoteCount, 23);
});
