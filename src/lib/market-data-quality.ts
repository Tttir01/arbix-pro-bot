export const MAX_LOCAL_FEED_AGE_MS = 5_000;

export interface MarketDataQualityInput {
  coinCount: number;
  wallexStableQuoteObserved: boolean;
  wallexCoinIrtQuoteCount: number;
  wallexCoinUsdtQuoteCount: number;
  nobitexStableQuoteObserved: boolean;
  nobitexCoinIrtQuoteCount: number;
  nobitexCoinUsdtQuoteCount: number;
  globalReferenceQuoteCount: number;
  invalidQuoteCount?: number;
  observedAtMs: number;
  nowMs?: number;
}

export interface MarketDataQuality {
  observedAt: string | null;
  localFeedAgeMs: number | null;
  localFeedFresh: boolean;
  observedExchangeQuoteCount: number;
  expectedExchangeQuoteCount: number;
  observedGlobalReferenceQuoteCount: number;
  expectedGlobalReferenceQuoteCount: number;
  estimatedQuoteCount: number;
  invalidQuoteCount: number;
  wallexStableQuoteObserved: boolean;
  nobitexStableQuoteObserved: boolean;
  sourceTimestampVerified: false;
  orderBookDepth: "MODELED_ESTIMATE";
  opportunityReportingEligible: false;
  liveExecutionEligible: false;
  opportunityReportingBlockedReasons: string[];
}

function boundedCount(value: number, maximum: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(maximum, Math.floor(value));
}

/**
 * A safe, finite, non-crossed best bid/ask quote. It is still only a ticker;
 * validating shape does not make its exchange timestamp or depth trustworthy.
 */
export interface NormalizedMarketQuote {
  bid: number;
  ask: number;
  last: number;
}

function parseMarketNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

export function normalizeMarketQuote(value: unknown): NormalizedMarketQuote | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const quote = value as Record<string, unknown>;
  const bid = parseMarketNumber(quote.bid);
  const ask = parseMarketNumber(quote.ask);
  const last = parseMarketNumber(quote.last);
  if (bid === null || ask === null || bid <= 0 || ask <= 0 || bid > ask) {
    return null;
  }
  return {
    bid,
    ask,
    last: last !== null && last > 0 ? last : (bid + ask) / 2,
  };
}

/**
 * Describes observed ticker coverage without asserting exchange timestamps or
 * order-book depth. Opportunity reporting remains fail-closed until source
 * timestamps and real L2 data are independently verified.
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

  const nowMs = input.nowMs ?? Date.now();
  const validObservedAt =
    Number.isFinite(input.observedAtMs) &&
    input.observedAtMs > 0 &&
    input.observedAtMs <= 8.64e15;
  const localFeedAgeMs = validObservedAt ? Math.max(0, nowMs - input.observedAtMs) : null;
  const localFeedFresh =
    localFeedAgeMs !== null &&
    nowMs >= input.observedAtMs &&
    localFeedAgeMs <= MAX_LOCAL_FEED_AGE_MS;
  const invalidQuoteCount = boundedCount(input.invalidQuoteCount ?? 0, expectedExchangeQuoteCount + expectedGlobalReferenceQuoteCount);
  const blockedReasons: string[] = [];
  if (!localFeedFresh) blockedReasons.push("LOCAL_FEED_STALE_OR_UNKNOWN");
  if (estimatedQuoteCount > 0) blockedReasons.push("MISSING_OR_ESTIMATED_QUOTES");
  if (invalidQuoteCount > 0) blockedReasons.push("INVALID_QUOTES_REJECTED");
  blockedReasons.push("EXCHANGE_SOURCE_TIMESTAMP_UNVERIFIED", "ORDER_BOOK_DEPTH_MODELED");

  return {
    observedAt: validObservedAt ? new Date(input.observedAtMs).toISOString() : null,
    localFeedAgeMs,
    localFeedFresh,
    observedExchangeQuoteCount,
    expectedExchangeQuoteCount,
    observedGlobalReferenceQuoteCount,
    expectedGlobalReferenceQuoteCount,
    estimatedQuoteCount,
    invalidQuoteCount,
    wallexStableQuoteObserved: input.wallexStableQuoteObserved,
    nobitexStableQuoteObserved: input.nobitexStableQuoteObserved,
    sourceTimestampVerified: false,
    orderBookDepth: "MODELED_ESTIMATE",
    opportunityReportingEligible: false,
    liveExecutionEligible: false,
    opportunityReportingBlockedReasons: blockedReasons,
  };
}
