export interface MarketDataQualityInput {
  coinCount: number;
  wallexStableQuoteObserved: boolean;
  wallexCoinIrtQuoteCount: number;
  wallexCoinUsdtQuoteCount: number;
  nobitexStableQuoteObserved: boolean;
  nobitexCoinIrtQuoteCount: number;
  nobitexCoinUsdtQuoteCount: number;
  globalReferenceQuoteCount: number;
  observedAtMs: number;
}

export interface MarketDataQuality {
  observedAt: string;
  observedExchangeQuoteCount: number;
  expectedExchangeQuoteCount: number;
  observedGlobalReferenceQuoteCount: number;
  expectedGlobalReferenceQuoteCount: number;
  estimatedQuoteCount: number;
  wallexStableQuoteObserved: boolean;
  nobitexStableQuoteObserved: boolean;
  sourceTimestampVerified: false;
  orderBookDepth: "MODELED_ESTIMATE";
  liveExecutionEligible: false;
}

function boundedCount(value: number, maximum: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(maximum, Math.floor(value));
}

/**
 * Describes the scanner's observed quote coverage without asserting exchange
 * timestamps or order-book depth. The current engine models missing quotes and
 * every depth ladder, so this summary can never mark a snapshot LIVE-ready.
 */
export function summarizeMarketDataQuality(
  input: MarketDataQualityInput
): MarketDataQuality {
  const coinCount = boundedCount(input.coinCount, 10_000);
  const expectedPerExchange = 1 + coinCount * 2;
  const expectedGlobalReferenceQuoteCount = coinCount;

  const observedExchangeQuoteCount = Math.min(
    expectedPerExchange * 2,
    Number(input.wallexStableQuoteObserved) +
      Number(input.nobitexStableQuoteObserved) +
      boundedCount(input.wallexCoinIrtQuoteCount, coinCount) +
      boundedCount(input.wallexCoinUsdtQuoteCount, coinCount) +
      boundedCount(input.nobitexCoinIrtQuoteCount, coinCount) +
      boundedCount(input.nobitexCoinUsdtQuoteCount, coinCount)
  );
  const observedGlobalReferenceQuoteCount = boundedCount(
    input.globalReferenceQuoteCount,
    expectedGlobalReferenceQuoteCount
  );
  const expectedExchangeQuoteCount = expectedPerExchange * 2;
  const estimatedQuoteCount =
    expectedExchangeQuoteCount - observedExchangeQuoteCount +
    expectedGlobalReferenceQuoteCount - observedGlobalReferenceQuoteCount;

  return {
    observedAt: new Date(Number.isFinite(input.observedAtMs) ? input.observedAtMs : 0).toISOString(),
    observedExchangeQuoteCount,
    expectedExchangeQuoteCount,
    observedGlobalReferenceQuoteCount,
    expectedGlobalReferenceQuoteCount,
    estimatedQuoteCount,
    wallexStableQuoteObserved: input.wallexStableQuoteObserved,
    nobitexStableQuoteObserved: input.nobitexStableQuoteObserved,
    sourceTimestampVerified: false,
    orderBookDepth: "MODELED_ESTIMATE",
    liveExecutionEligible: false,
  };
}
