import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePaperExecutionNumbers,
  PaperExecutionValidationError,
} from "./paper-execution-validation.ts";

const options = { minCapitalIrt: 50_000, defaultCapitalIrt: 100_000 };

function rejects(body, pattern) {
  assert.throws(
    () => normalizePaperExecutionNumbers(body, options),
    (error) => {
      assert.ok(error instanceof PaperExecutionValidationError);
      if (pattern) assert.match(error.message, pattern);
      return true;
    },
  );
}

test("normalizes safe numeric strings and computes net profit when omitted", () => {
  assert.deepEqual(
    normalizePaperExecutionNumbers(
      {
        capitalIrt: "75000.4",
        grossProfitIrt: "2400.6",
        totalFeeIrt: "300.2",
        slippageIrt: 50.1,
        estimatedExecutionMs: "149.6",
      },
      options,
    ),
    {
      strategyType: "triangular_wallex",
      strategyLabel: "مثلثی (والکس)",
      path: "IRT → LTC → USDT → IRT",
      coin: "LTC",
      legs: [],
      capitalIrt: 75_000,
      grossProfitIrt: 2_401,
      totalFeeIrt: 300,
      slippageIrt: 50,
      netProfitIrt: 2_051,
      estimatedExecutionMs: 150,
    },
  );
});

test("normalizes bounded strategy metadata without coercing objects", () => {
  const normalized = normalizePaperExecutionNumbers(
    {
      strategyType: "twoway",
      strategyLabel: "  تست PAPER  ",
      path: " BTC/IRT → IRT ",
      coin: " btc ",
    },
    options,
  );
  assert.equal(normalized.strategyType, "twoway");
  assert.equal(normalized.strategyLabel, "تست PAPER");
  assert.equal(normalized.path, "BTC/IRT → IRT");
  assert.equal(normalized.coin, "BTC");
  rejects({ strategyType: {} }, /strategyType must be text/);
  rejects({ strategyType: "unknown" }, /unsupported/);
  rejects({ strategyLabel: "x".repeat(121) }, /invalid length/);
  rejects({ strategyLabel: "safe\nforged" }, /control characters/);
  rejects({ path: `safe${String.fromCharCode(0x2028)}forged` }, /control characters/);
  rejects({ coin: "BTC/IRT" }, /coin is invalid/);
});

test("validates and strips PAPER leg metadata to bounded supported fields", () => {
  const normalized = normalizePaperExecutionNumbers(
    {
      legs: [
        {
          step: 1,
          exchange: "wallex",
          pair: "BTC/IRT",
          side: "BUY",
          price: 123.45,
          description: "not persisted",
          feePct: 100,
        },
      ],
    },
    options,
  );
  assert.deepEqual(normalized.legs, [
    { step: 1, exchange: "wallex", pair: "BTC/IRT", side: "BUY", price: 123.45 },
  ]);
});

test("rejects malformed, oversized, and unsafe PAPER leg arrays", () => {
  rejects({ legs: {} }, /legs must be an array/);
  rejects({ legs: [null] }, /legs\[0\]/);
  rejects({ legs: Array.from({ length: 7 }, (_, index) => ({ step: index + 1 })) }, /at most 6/);
  rejects({ legs: [{ step: 2, exchange: "wallex", pair: "BTCIRT", side: "BUY", price: 1 }] }, /step/);
  rejects({ legs: [{ step: 1, exchange: "unknown", pair: "BTCIRT", side: "BUY", price: 1 }] }, /exchange/);
  rejects({ legs: [{ step: 1, exchange: "wallex", pair: "BTC IRT", side: "BUY", price: 1 }] }, /pair/);
  rejects({ legs: [{ step: 1, exchange: "wallex", pair: "BTCIRT", side: "BUY", price: Infinity }] }, /price/);
});

test("rejects non-object request bodies and unsupported numeric types", () => {
  rejects(null, /object/);
  rejects([], /object/);
  rejects({ capitalIrt: true }, /capitalIrt/);
  rejects({ grossProfitIrt: {} }, /grossProfitIrt/);
  rejects({ totalFeeIrt: "   " }, /totalFeeIrt/);
});

test("rejects NaN, infinities, malformed strings, and values outside safe range", () => {
  for (const value of [NaN, Infinity, -Infinity, "NaN", "Infinity", "12xyz", 9_007_199_254_740_992]) {
    rejects({ grossProfitIrt: value }, /grossProfitIrt/);
  }
  rejects({ grossProfitIrt: 9_007_199_254_740_991, totalFeeIrt: -1 }, /negative/);
});

test("rejects zero and negative capital and clamps small positive capital to venue minimum", () => {
  rejects({ capitalIrt: 0 }, /positive/);
  rejects({ capitalIrt: -1 }, /positive/);
  assert.equal(normalizePaperExecutionNumbers({ capitalIrt: 1 }, options).capitalIrt, 50_000);
});

test("uses a safe default for malformed configured capital and only defaults absent request values", () => {
  assert.equal(
    normalizePaperExecutionNumbers({}, { minCapitalIrt: 50_000, defaultCapitalIrt: Infinity }).capitalIrt,
    100_000,
  );
  rejects({ capitalIrt: "not-a-number" }, /capitalIrt/);
  rejects({ estimatedExecutionMs: -1 }, /estimatedExecutionMs/);
  rejects({ estimatedExecutionMs: 300_001 }, /estimatedExecutionMs/);
});

test("derives net profit, enforces the supplied total, and rejects overflow", () => {
  rejects({ grossProfitIrt: -9_007_199_254_740_991, totalFeeIrt: 1, slippageIrt: 0 }, /netProfitIrt/);
  rejects({ grossProfitIrt: 1_000, totalFeeIrt: 100, slippageIrt: 50, netProfitIrt: 999 }, /must equal/);
  assert.equal(
    normalizePaperExecutionNumbers(
      { grossProfitIrt: 1_000, totalFeeIrt: 100, slippageIrt: 50, netProfitIrt: 850 },
      options,
    ).netProfitIrt,
    850,
  );
  assert.equal(
    normalizePaperExecutionNumbers({ grossProfitIrt: -100, totalFeeIrt: 30, slippageIrt: 20 }, options).netProfitIrt,
    -150,
  );
});
