export interface LiveLegInput {
  step: number;
  exchange: "wallex" | "nobitex";
  pair: string; // e.g. "LTC/IRT" | "LTC/USDT" | "USDT/IRT"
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
  ok: boolean;
  receipts: LiveOrderReceipt[];
  totalLatencyMs: number;
  errorCode?: "GEO_IP_TIMEOUT" | "AUTH_ERROR" | "EXCHANGE_REJECTED";
  errorMessageFa?: string;
}

function toWallexSymbol(pair: string): string {
  const [base, quote] = pair.toUpperCase().split("/");
  const mappedQuote = quote === "IRT" ? "TMN" : quote;
  return `${base}${mappedQuote}`;
}

function toNobitexCurrencies(pair: string): {
  srcCurrency: string;
  dstCurrency: string;
  isRls: boolean;
} {
  const [base, quote] = pair.toLowerCase().split("/");
  const isRls = quote === "irt";
  return {
    srcCurrency: base,
    dstCurrency: isRls ? "rls" : quote,
    isRls,
  };
}

async function submitWallexOrderStrict(params: {
  baseUrl: string;
  apiKey: string;
  leg: LiveLegInput;
  quantity: number;
}): Promise<
  | { ok: true; receipt: LiveOrderReceipt }
  | {
      ok: false;
      errorCode: "GEO_IP_TIMEOUT" | "AUTH_ERROR" | "EXCHANGE_REJECTED";
      errorMessageFa: string;
    }
> {
  const started = Date.now();
  const symbol = toWallexSymbol(params.leg.pair);
  const cleanBase = params.baseUrl.replace(/\/+$/, "");

  try {
    const res = await fetch(`${cleanBase}/v1/account/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-API-Key": params.apiKey,
      },
      body: JSON.stringify({
        symbol,
        type: "MARKET",
        side: params.leg.side,
        quantity: String(Number(params.quantity.toFixed(6))),
      }),
      signal: AbortSignal.timeout(3500),
    });

    const latencyMs = Math.max(20, Date.now() - started);

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        errorCode: "AUTH_ERROR",
        errorMessageFa:
          "کلید API والکس نامعتبر است یا دسترسی «معامله (Trade)» و IP مجاز برای آن فعال نشده است.",
      };
    }

    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      message?: string;
      result?: { clientOrderId?: string; id?: string | number };
    };

    if (res.ok && (json.success !== false) && (json.result?.id || json.result?.clientOrderId)) {
      return {
        ok: true,
        receipt: {
          step: params.leg.step,
          exchange: "wallex",
          pair: params.leg.pair,
          side: params.leg.side,
          orderId: `WLX-${json.result.id ?? json.result.clientOrderId}`,
          latencyMs,
        },
      };
    }

    return {
      ok: false,
      errorCode: "EXCHANGE_REJECTED",
      errorMessageFa: `صرافی والکس سفارش را رد کرد: ${
        json.message || `HTTP ${res.status} (موجودی واقعی یا حداقل حجم سفارش را بررسی کنید)`
      }`,
    };
  } catch {
    return {
      ok: false,
      errorCode: "GEO_IP_TIMEOUT",
      errorMessageFa:
        "فایروال جغرافیایی ایران (Geo-IP): سرور ابری خارج از کشور اجازه اتصال مستقیم به api.wallex.ir را ندارد. برای معامله واقعی، «پل اجرایی ایران (Iran Bridge)» را روی سیستم خود اجرا کنید.",
    };
  }
}

async function submitNobitexOrderStrict(params: {
  baseUrl: string;
  apiToken: string;
  leg: LiveLegInput;
  quantity: number;
}): Promise<
  | { ok: true; receipt: LiveOrderReceipt }
  | {
      ok: false;
      errorCode: "GEO_IP_TIMEOUT" | "AUTH_ERROR" | "EXCHANGE_REJECTED";
      errorMessageFa: string;
    }
> {
  const started = Date.now();
  const { srcCurrency, dstCurrency, isRls } = toNobitexCurrencies(
    params.leg.pair
  );
  const effectivePrice = isRls
    ? Math.round(params.leg.price * 10)
    : params.leg.price;
  const cleanBase = params.baseUrl.replace(/\/+$/, "");

  try {
    const res = await fetch(`${cleanBase}/market/orders/add`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Token ${params.apiToken}`,
      },
      body: JSON.stringify({
        type: params.leg.side.toLowerCase(),
        execution: "market",
        srcCurrency,
        dstCurrency,
        amount: String(Number(params.quantity.toFixed(6))),
        price: effectivePrice,
      }),
      signal: AbortSignal.timeout(3500),
    });

    const latencyMs = Math.max(20, Date.now() - started);

    if (res.status === 401 || res.status === 403) {
      return {
        ok: false,
        errorCode: "AUTH_ERROR",
        errorMessageFa:
          "توکن API نوبیتکس نامعتبر است یا محدودیت IP روی توکن نوبیتکس فعال است.",
      };
    }

    const json = (await res.json().catch(() => ({}))) as {
      status?: string;
      code?: string;
      message?: string;
      order?: { id?: number | string };
    };

    if (res.ok && json.status === "ok" && json.order?.id) {
      return {
        ok: true,
        receipt: {
          step: params.leg.step,
          exchange: "nobitex",
          pair: params.leg.pair,
          side: params.leg.side,
          orderId: `NBX-${json.order.id}`,
          latencyMs,
        },
      };
    }

    return {
      ok: false,
      errorCode: "EXCHANGE_REJECTED",
      errorMessageFa: `صرافی نوبیتکس سفارش را رد کرد: ${
        json.message ||
        json.code ||
        `HTTP ${res.status} (موجودی واقعی یا حداقل سفارش نوبیتکس را بررسی کنید)`
      }`,
    };
  } catch {
    return {
      ok: false,
      errorCode: "GEO_IP_TIMEOUT",
      errorMessageFa:
        "فایروال جغرافیایی ایران (Geo-IP): سرور ابری خارج از کشور اجازه اتصال مستقیم به apiv2.nobitex.ir را ندارد. برای معامله واقعی، «پل اجرایی ایران (Iran Bridge)» را روی سیستم خود اجرا کنید.",
    };
  }
}

export async function executeMultiLegLiveOrders(params: {
  strategyType: string;
  capitalIrt: number;
  legs: LiveLegInput[];
  wallexApiKey: string;
  nobitexApiToken: string;
  wallexBaseUrl?: string;
  nobitexBaseUrl?: string;
}): Promise<LiveExecutionOutcome> {
  const t0 = Date.now();
  const wallexBase = params.wallexBaseUrl || "https://api.wallex.ir";
  const nobitexBase = params.nobitexBaseUrl || "https://apiv2.nobitex.ir";
  const legs = params.legs;

  if (legs.length === 0) {
    return {
      ok: false,
      receipts: [],
      totalLatencyMs: 10,
      errorCode: "EXCHANGE_REJECTED",
      errorMessageFa: "پله‌های سفارش خالی است.",
    };
  }

  if (params.strategyType === "twoway" && legs.length >= 2) {
    const qty = params.capitalIrt / Math.max(1, legs[0].price);
    const [r1, r2] = await Promise.all([
      legs[0].exchange === "wallex"
        ? submitWallexOrderStrict({
            baseUrl: wallexBase,
            apiKey: params.wallexApiKey,
            leg: legs[0],
            quantity: qty,
          })
        : submitNobitexOrderStrict({
            baseUrl: nobitexBase,
            apiToken: params.nobitexApiToken,
            leg: legs[0],
            quantity: qty,
          }),
      legs[1].exchange === "wallex"
        ? submitWallexOrderStrict({
            baseUrl: wallexBase,
            apiKey: params.wallexApiKey,
            leg: legs[1],
            quantity: qty,
          })
        : submitNobitexOrderStrict({
            baseUrl: nobitexBase,
            apiToken: params.nobitexApiToken,
            leg: legs[1],
            quantity: qty,
          }),
    ]);

    if (!r1.ok) {
      return {
        ok: false,
        receipts: [],
        totalLatencyMs: Math.max(20, Date.now() - t0),
        errorCode: r1.errorCode,
        errorMessageFa: r1.errorMessageFa,
      };
    }
    if (!r2.ok) {
      return {
        ok: false,
        receipts: [r1.receipt],
        totalLatencyMs: Math.max(20, Date.now() - t0),
        errorCode: r2.errorCode,
        errorMessageFa: r2.errorMessageFa,
      };
    }

    return {
      ok: true,
      receipts: [r1.receipt, r2.receipt],
      totalLatencyMs: Math.max(40, Date.now() - t0),
    };
  }

  // Sequential 3-leg Triangular execution
  const receipts: LiveOrderReceipt[] = [];
  let runningAmount = params.capitalIrt;

  for (const leg of legs) {
    const qty =
      leg.side === "BUY"
        ? runningAmount / Math.max(0.00001, leg.price)
        : runningAmount;

    const res =
      leg.exchange === "wallex"
        ? await submitWallexOrderStrict({
            baseUrl: wallexBase,
            apiKey: params.wallexApiKey,
            leg,
            quantity: qty,
          })
        : await submitNobitexOrderStrict({
            baseUrl: nobitexBase,
            apiToken: params.nobitexApiToken,
            leg,
            quantity: qty,
          });

    if (!res.ok) {
      return {
        ok: false,
        receipts,
        totalLatencyMs: Math.max(20, Date.now() - t0),
        errorCode: res.errorCode,
        errorMessageFa: res.errorMessageFa,
      };
    }

    receipts.push(res.receipt);
    runningAmount =
      leg.side === "BUY" ? qty : runningAmount * Math.max(0.00001, leg.price);
  }

  return {
    ok: true,
    receipts,
    totalLatencyMs: Math.max(50, Date.now() - t0),
  };
}
