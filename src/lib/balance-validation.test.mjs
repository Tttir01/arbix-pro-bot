import test from "node:test";
import assert from "node:assert/strict";
import {
  isSafeExchangeBalanceAmount,
  normalizeExchangeBalanceBatch,
  MAX_SAFE_EXCHANGE_BALANCE,
} from "./balance-validation.ts";

test("exchange balance amounts accept finite non-negative values within safe range", () => {
  for (const value of [0, 0.00000001, MAX_SAFE_EXCHANGE_BALANCE]) {
    assert.equal(isSafeExchangeBalanceAmount(value), true);
  }
});

test("balance sync batches normalize assets and require unique safe entries", () => {
  assert.deepEqual(
    normalizeExchangeBalanceBatch([
      { exchange: "wallex", asset: "btc", free: 0.25 },
      { exchange: "nobitex", asset: "USDT", free: 12, locked: 2 },
    ]),
    {
      ok: true,
      balances: [
        { exchange: "wallex", asset: "BTC", free: 0.25, locked: 0 },
        { exchange: "nobitex", asset: "USDT", free: 12, locked: 2 },
      ],
    },
  );
  assert.deepEqual(
    normalizeExchangeBalanceBatch([
      { exchange: "wallex", asset: "btc", free: 1 },
      { exchange: "wallex", asset: "BTC", free: 2 },
    ]),
    { ok: false, reason: "duplicate_asset" },
  );
});

test("balance sync batches reject empty, oversized, or invalid data", () => {
  assert.deepEqual(normalizeExchangeBalanceBatch([]), { ok: false, reason: "invalid_batch" });
  assert.deepEqual(normalizeExchangeBalanceBatch(Array.from({ length: 501 }, () => ({}))), {
    ok: false,
    reason: "invalid_batch",
  });
  assert.deepEqual(
    normalizeExchangeBalanceBatch([{ exchange: "wallex", asset: "BTC", free: Infinity }]),
    { ok: false, reason: "invalid_item" },
  );
});

test("exchange balance amounts reject negatives, overflow, strings, and non-finite values", () => {
  for (const value of [-1, MAX_SAFE_EXCHANGE_BALANCE + 1, Infinity, -Infinity, NaN, "1", null]) {
    assert.equal(isSafeExchangeBalanceAmount(value), false);
  }
});
