import test from "node:test";
import assert from "node:assert/strict";
import { normalizeScannerCapitalOverride } from "./scanner-input.ts";
import { MAX_SAFE_CONFIG_IRT } from "./config-validation.ts";
import { MIN_EXCHANGE_CAPITAL_IRT } from "./format.ts";

test("scanner accepts and rounds safe capital overrides", () => {
  assert.equal(
    normalizeScannerCapitalOverride(String(MIN_EXCHANGE_CAPITAL_IRT + 0.4)),
    MIN_EXCHANGE_CAPITAL_IRT,
  );
  assert.equal(
    normalizeScannerCapitalOverride(String(MAX_SAFE_CONFIG_IRT)),
    MAX_SAFE_CONFIG_IRT,
  );
});

test("scanner ignores malformed and overflowing capital overrides", () => {
  for (const value of [null, "", "not-a-number", "Infinity", "1e308", "-1", "1", "9".repeat(10_000)]) {
    assert.equal(normalizeScannerCapitalOverride(value), undefined);
  }
  assert.equal(
    normalizeScannerCapitalOverride(String(MAX_SAFE_CONFIG_IRT + 10)),
    undefined,
  );
});
