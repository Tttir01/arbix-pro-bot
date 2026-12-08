import test from "node:test";
import assert from "node:assert/strict";
import { executeMultiLegLiveOrders } from "./exchange-clients.ts";
import { getConfigPatchLockReason } from "./live-safety.ts";
import { getTelegramBridgeCommandBlockReason } from "./telegram-bridge-safety.ts";
import {
  buildArbixRebalanceReport,
  buildArbixStatusReport,
  buildArbixTelegramReport,
} from "./format.ts";

test("config lock rejects LIVE and new exchange credentials before storage access", () => {
  assert.equal(
    getConfigPatchLockReason({ tradingMode: "LIVE" }),
    "LIVE_EXECUTION_LOCKED"
  );
  assert.equal(
    getConfigPatchLockReason({ wallexApiKey: "new-key" }),
    "EXCHANGE_CREDENTIALS_DISABLED"
  );
  assert.equal(
    getConfigPatchLockReason({ nobitexApiToken: "new-token" }),
    "EXCHANGE_CREDENTIALS_DISABLED"
  );
  assert.equal(
    getConfigPatchLockReason({ tradingMode: "PAPER", wallexApiKey: "  " }),
    null
  );
});

test("Telegram status distinguishes estimated prices from observed quotes and marks depth unverified", () => {
  const report = buildArbixStatusReport({
    mode: "PAPER",
    autoExecute: true,
    killSwitch: false,
    wallexUsdtIrt: 298_902,
    nobitexUsdtIrt: 89_838,
    wallexLatencyMs: 707,
    nobitexLatencyMs: 95,
    wallexLatencyMeasured: true,
    nobitexLatencyMeasured: false,
    wallexStableQuoteObserved: true,
    nobitexStableQuoteObserved: false,
    minNetProfitPct: 0.25,
    defaultCapitalIrt: 100_000,
  });

  assert.match(report, /تیکر مشاهده‌شدهٔ USDT\/IRT والکس .*298,902/);
  assert.match(report, /نرخ مشاهده‌شدهٔ USDT\/IRT نوبیتکس در دسترس نیست؛ مقدار مدل‌شده پنهان است/);
  assert.doesNotMatch(report, /89,838/);
  assert.match(report, /عمق بازار مدل‌شده و LIVE قفل است/);
  assert.match(report, /پایش خودکار PAPER/);
  assert.match(report, /نامشخص/);
});

test("PAPER report is labeled as a simulation, not an exchange execution", () => {
  const report = buildArbixTelegramReport({
    mode: "PAPER",
    strategyLabel: "test strategy",
    path: "IRT -> BTC",
    capitalIrt: 100_000,
    netProfitIrt: 1_000,
    netProfitPct: 1,
    totalFeeIrt: 100,
    slippageIrt: 50,
    executionMs: 20,
    status: "SIMULATED",
  });
  assert.match(report, /گزارش شبیه‌سازی آربیتراژ/);
  assert.match(report, /حالت: 🟡 معامله کاغذی \(PAPER\)/);
  assert.match(report, /وضعیت: SIMULATED/);
  assert.doesNotMatch(report, /گزارش اجرای آربیتراژ/);
});

test("legacy LIVE/FILLED records are reported as unverified, not executed", () => {
  const report = buildArbixTelegramReport({
    mode: "LIVE",
    strategyLabel: "old strategy",
    path: "IRT -> BTC",
    capitalIrt: 100_000,
    netProfitIrt: 1_000,
    netProfitPct: 1,
    totalFeeIrt: 100,
    slippageIrt: 50,
    executionMs: 20,
    status: "FILLED",
  });
  assert.match(report, /LIVE تأییدنشده/);
  assert.doesNotMatch(report, /LIVE \(تطبیق‌شده با صرافی\)/);
});

test("PAPER rebalance report cannot be mistaken for an on-chain transfer", () => {
  const report = buildArbixRebalanceReport({
    mode: "PAPER",
    fromExchangeFa: "والکس",
    toExchangeFa: "نوبیتکس",
    asset: "USDT",
    amount: 10,
    network: "TRC20",
    networkFeeAsset: 1,
    networkFeeIrt: 100,
    status: "SIMULATED",
    txRef: "PAPER-SIM-TRC20-123456",
  });
  assert.match(report, /گزارش شبیه‌سازی توازن موجودی/);
  assert.match(report, /بدون تراکنش شبکه/);
  assert.match(report, /شناسهٔ محلی PAPER \(نه شناسهٔ تراکنش\)/);
});

test("LIVE executor is a hard lock and never calls the network", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("network access must remain disabled");
  };

  try {
    const result = await executeMultiLegLiveOrders({
      strategyType: "triangular_wallex",
      capitalIrt: 100_000,
      legs: [{ step: 1, exchange: "wallex", pair: "BTC/IRT", side: "BUY", price: 1 }],
      wallexApiKey: "test-key",
      nobitexApiToken: "test-token",
    });
    assert.deepEqual(result, {
      ok: false,
      receipts: [],
      totalLatencyMs: 0,
      errorCode: "LIVE_EXECUTION_LOCKED",
      errorMessageFa: "ارسال سفارش LIVE تا تکمیل و آزمون مستقل کنترل‌های ایمنی غیرفعال است.",
    });
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
