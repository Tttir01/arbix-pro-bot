import test from "node:test";
import assert from "node:assert/strict";
import { normalizeMarketQuote, summarizeMarketDataQuality } from "./market-data-quality.ts";

const coinCount = 8;
const observedAtMs = Date.UTC(2026, 11, 8, 12, 0, 0);
const allQuotesObserved = {
  coinCount,
  wallexStableQuoteObserved: true,
  wallexCoinIrtQuoteCount: coinCount,
  wallexCoinUsdtQuoteCount: coinCount,
  nobitexStableQuoteObserved: true,
  nobitexCoinIrtQuoteCount: coinCount,
  nobitexCoinUsdtQuoteCount: coinCount,
  globalReferenceQuoteCount: coinCount,
  observedAtMs,
  nowMs: observedAtMs + 1_000,
};

test("missing quotes are counted as estimates and never mark LIVE-ready", () => {
  const quality = summarizeMarketDataQuality({
    ...allQuotesObserved,
    wallexStableQuoteObserved: false,
    wallexCoinIrtQuoteCount: 0,
    wallexCoinUsdtQuoteCount: 0,
    nobitexStableQuoteObserved: false,
    nobitexCoinIrtQuoteCount: 0,
    nobitexCoinUsdtQuoteCount: 0,
    globalReferenceQuoteCount: 0,
  });

  assert.equal(quality.observedExchangeQuoteCount, 0);
  assert.equal(quality.expectedExchangeQuoteCount, 34);
  assert.equal(quality.observedGlobalReferenceQuoteCount, 0);
  assert.equal(quality.expectedGlobalReferenceQuoteCount, 8);
  assert.equal(quality.estimatedQuoteCount, 42);
  assert.equal(quality.localFeedFresh, true);
  assert.equal(quality.orderBookDepth, "MODELED_ESTIMATE");
  assert.equal(quality.sourceTimestampVerified, false);
  assert.equal(quality.opportunityReportingEligible, false);
  assert.equal(quality.liveExecutionEligible, false);
});

test("full fresh ticker coverage still cannot publish opportunities without verified source time and L2", () => {
  const quality = summarizeMarketDataQuality(allQuotesObserved);

  assert.equal(quality.observedExchangeQuoteCount, quality.expectedExchangeQuoteCount);
  assert.equal(quality.observedGlobalReferenceQuoteCount, quality.expectedGlobalReferenceQuoteCount);
  assert.equal(quality.estimatedQuoteCount, 0);
  assert.equal(quality.localFeedFresh, true);
  assert.equal(quality.orderBookDepth, "MODELED_ESTIMATE");
  assert.equal(quality.sourceTimestampVerified, false);
  assert.equal(quality.opportunityReportingEligible, false);
  assert.equal(quality.opportunityReportingBlockedReasons.includes("EXCHANGE_SOURCE_TIMESTAMP_UNVERIFIED"), true);
  assert.equal(quality.liveExecutionEligible, false);
});

test("stale, future-dated, and missing local feed times fail closed", () => {
  const stale = summarizeMarketDataQuality({
    ...allQuotesObserved,
    nowMs: observedAtMs + 5_001,
  });
  const future = summarizeMarketDataQuality({
    ...allQuotesObserved,
    nowMs: observedAtMs - 1,
  });
  const missing = summarizeMarketDataQuality({
    ...allQuotesObserved,
    observedAtMs: Number.NaN,
  });

  assert.equal(stale.localFeedFresh, false);
  assert.equal(stale.opportunityReportingBlockedReasons[0], "LOCAL_FEED_STALE_OR_UNKNOWN");
  assert.equal(future.localFeedFresh, false);
  assert.equal(future.observedAt, new Date(observedAtMs).toISOString());
  assert.equal(missing.localFeedFresh, false);
  assert.equal(missing.observedAt, null);
});

test("invalid quote counts are bounded and reported as a blocking condition", () => {
  const quality = summarizeMarketDataQuality({
    ...allQuotesObserved,
    invalidQuoteCount: 999,
  });

  assert.equal(quality.invalidQuoteCount, 42);
  assert.equal(quality.opportunityReportingBlockedReasons.includes("INVALID_QUOTES_REJECTED"), true);
});

test("quote normalization rejects missing, non-finite, non-positive, and crossed books", () => {
  assert.equal(normalizeMarketQuote(null), null);
  assert.equal(normalizeMarketQuote({ bid: "NaN", ask: 12, last: 11 }), null);
  assert.equal(normalizeMarketQuote({ bid: 0, ask: 12, last: 11 }), null);
  assert.equal(normalizeMarketQuote({ bid: 13, ask: 12, last: 12 }), null);
  assert.deepEqual(normalizeMarketQuote({ bid: "10", ask: "12", last: "0" }), {
    bid: 10,
    ask: 12,
    last: 11,
  });
});

test("quote normalization rejects coercible non-numeric JSON values", () => {
  assert.equal(normalizeMarketQuote([]), null);
  assert.equal(normalizeMarketQuote({ bid: true, ask: 12, last: 11 }), null);
  assert.equal(normalizeMarketQuote({ bid: [10], ask: 12, last: 11 }), null);
  assert.equal(normalizeMarketQuote({ bid: "", ask: 12, last: 11 }), null);
  assert.equal(normalizeMarketQuote({ bid: "  ", ask: 12, last: 11 }), null);
  assert.equal(normalizeMarketQuote({ bid: "0x10", ask: 12, last: 11 }), null);
  assert.deepEqual(normalizeMarketQuote({ bid: "10.5", ask: "12e0", last: true }), {
    bid: 10.5,
    ask: 12,
    last: 11.25,
  });
});

test("market coverage counts are bounded to supported instruments", () => {
  const quality = summarizeMarketDataQuality({
    ...allQuotesObserved,
    wallexCoinIrtQuoteCount: 500,
    wallexCoinUsdtQuoteCount: Number.NaN,
    nobitexCoinIrtQuoteCount: -4,
    nobitexCoinUsdtQuoteCount: 1.9,
    globalReferenceQuoteCount: 99,
  });

  assert.equal(quality.observedExchangeQuoteCount, 11);
  assert.equal(quality.observedGlobalReferenceQuoteCount, coinCount);
  assert.equal(quality.estimatedQuoteCount, 23);
});
