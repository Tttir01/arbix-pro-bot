export interface LiveLegInput {
  step: number;
  exchange: "wallex" | "nobitex";
  pair: string;
  side: "BUY" | "SELL";
  price: number;
}

export interface LiveOrderReceipt {
  step: number;
  exchange: "wallex" | "nobitex";
  pair: string;
  side: "BUY" | "SELL";
  orderId: string;
  latencyMs: number;
}

export interface LiveExecutionOutcome {
  ok: false;
  receipts: [];
  totalLatencyMs: 0;
  errorCode: "LIVE_EXECUTION_LOCKED";
  errorMessageFa: string;
}

/**
 * Emergency hard lock. Keep this export for callers, but do not make network
 * requests here until the separate LIVE readiness gates and adapter tests pass.
 */
export async function executeMultiLegLiveOrders(_params: {
  strategyType: string;
  capitalIrt: number;
  legs: LiveLegInput[];
  wallexApiKey: string;
  nobitexApiToken: string;
  wallexBaseUrl?: string;
  nobitexBaseUrl?: string;
}): Promise<LiveExecutionOutcome> {
  return {
    ok: false,
    receipts: [],
    totalLatencyMs: 0,
    errorCode: "LIVE_EXECUTION_LOCKED",
    errorMessageFa: "ارسال سفارش LIVE تا تکمیل و آزمون مستقل کنترل‌های ایمنی غیرفعال است.",
  };
}
