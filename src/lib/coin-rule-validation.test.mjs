import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCoinRulePatch } from "./coin-rule-validation.ts";

const validInput = {
  coin: "btc",
  isEnabled: true,
  autoBotAllowed: false,
  isPinned: true,
  customCapitalIrt: 250_000.6,
  minProfitOverridePct: 1.25,
  preferredNetwork: "TRC20 (TRON)",
  networkFeeAsset: 0.5,
};

test("coin rule patch normalizes valid symbols and bounded fields", () => {
  assert.deepEqual(normalizeCoinRulePatch(validInput), {
    ok: true,
    value: {
      coin: "BTC",
      patch: {
        isEnabled: true,
        autoBotAllowed: false,
        isPinned: true,
        customCapitalIrt: 250_001,
        minProfitOverridePct: 1.25,
        preferredNetwork: "TRC20 (TRON)",
        networkFeeAsset: 0.5,
      },
    },
  });
});

test("coin rule patch rejects malformed symbols and unsafe field values", () => {
  const invalidCases = [
    [{ ...validInput, coin: "../btc" }, "coin"],
    [{ ...validInput, customCapitalIrt: Infinity }, "customCapitalIrt"],
    [{ ...validInput, customCapitalIrt: Number.MAX_SAFE_INTEGER + 1 }, "customCapitalIrt"],
    [{ ...validInput, minProfitOverridePct: 100.01 }, "minProfitOverridePct"],
    [{ ...validInput, minProfitOverridePct: NaN }, "minProfitOverridePct"],
    [{ ...validInput, preferredNetwork: "TRC20\nInjected" }, "preferredNetwork"],
    [{ ...validInput, preferredNetwork: "x".repeat(81) }, "preferredNetwork"],
    [{ ...validInput, networkFeeAsset: Infinity }, "networkFeeAsset"],
    [{ ...validInput, isEnabled: "true" }, "isEnabled"],
    [{ ...validInput, unexpected: true }, "unexpected"],
    [{ coin: "BTC" }, "patch"],
  ];
  for (const [input, field] of invalidCases) {
    assert.deepEqual(normalizeCoinRulePatch(input), { ok: false, field });
  }
});
