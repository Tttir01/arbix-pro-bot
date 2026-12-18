import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeRebalanceSimulationInput,
  parseRebalanceTransferId,
} from "./rebalance-validation.ts";

const valid = {
  fromExchange: "wallex",
  asset: "usdt",
  amount: 125.5,
  network: "TRC20 (TRON)",
  networkFeeAsset: 1,
  networkFeeIrt: 89_650,
  estimatedMinutes: 2,
  instantSettle: false,
};

test("rebalance simulator normalizes valid values without enabling a real transfer", () => {
  assert.deepEqual(normalizeRebalanceSimulationInput(valid), {
    ok: true,
    value: {
      ...valid,
      asset: "USDT",
    },
  });
});

test("rebalance simulator rejects invalid venues, asset symbols, and unsafe amounts", () => {
  const invalidCases = [
    [{ ...valid, fromExchange: "unknown" }, "fromExchange"],
    [{ ...valid, asset: "../../secret" }, "asset"],
    [{ ...valid, amount: 0 }, "amount"],
    [{ ...valid, amount: Infinity }, "amount"],
    [{ ...valid, amount: "100" }, "amount"],
    [{ ...valid, amount: Number.MAX_SAFE_INTEGER + 1 }, "amount"],
  ];
  for (const [input, field] of invalidCases) {
    assert.deepEqual(normalizeRebalanceSimulationInput(input), { ok: false, field });
  }
});

test("rebalance simulator rejects unsafe fees, control characters, and unbounded durations", () => {
  const invalidCases = [
    [{ ...valid, network: "TRC20\nInjected" }, "network"],
    [{ ...valid, network: "x".repeat(81) }, "network"],
    [{ ...valid, networkFeeAsset: Infinity }, "networkFeeAsset"],
    [{ ...valid, networkFeeIrt: -1 }, "networkFeeIrt"],
    [{ ...valid, estimatedMinutes: 1.5 }, "estimatedMinutes"],
    [{ ...valid, estimatedMinutes: 525_601 }, "estimatedMinutes"],
    [{ ...valid, instantSettle: "true" }, "instantSettle"],
  ];
  for (const [input, field] of invalidCases) {
    assert.deepEqual(normalizeRebalanceSimulationInput(input), { ok: false, field });
  }
});

test("rebalance transfer IDs must be positive safe integers", () => {
  assert.equal(parseRebalanceTransferId(1), 1);
  for (const value of [0, -1, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1, "1", null]) {
    assert.equal(parseRebalanceTransferId(value), null);
  }
});
