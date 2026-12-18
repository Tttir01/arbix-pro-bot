import test from "node:test";
import assert from "node:assert/strict";
import { parseNobitexWallets, parseWallexBalanceMap } from "./external-balance-validation.ts";

test("external balance parsers normalize valid numeric strings and exchange currency units", () => {
  assert.deepEqual(parseWallexBalanceMap({ btc: { value: "0.25", locked: "0.05" }, TMN: { value: 120 } }), [
    { exchange: "wallex", asset: "BTC", free: 0.25, locked: 0.05 },
    { exchange: "wallex", asset: "IRT", free: 120, locked: 0 },
  ]);
  assert.deepEqual(parseNobitexWallets([
    { currency: "btc", activeBalance: "0.5", blockedBalance: "0.1" },
    { currency: "RLS", activeBalance: "1200", blockedBalance: "500" },
  ]), [
    { exchange: "nobitex", asset: "BTC", free: 0.5, locked: 0.1 },
    { exchange: "nobitex", asset: "IRT", free: 120, locked: 50 },
  ]);
});

test("external balance parsers fail the whole snapshot for malformed, unsafe, or duplicate entries", () => {
  for (const value of [
    { BTC: { value: "1" }, btc: { value: "2" } },
    { BTC: { value: "not-a-number" } },
    { BTC: { value: "9007199254740992" } },
    { "BAD-ASSET": { value: "1" } },
    { BTC: {} },
    Array.from({ length: 501 }, (_, i) => ({ [`A${i}`]: { value: 1 } })).reduce((a, b) => Object.assign(a, b), {}),
  ]) assert.throws(() => parseWallexBalanceMap(value));

  for (const wallets of [
    [{ currency: "BTC", activeBalance: "1" }, { currency: "btc", activeBalance: "2" }],
    [{ currency: "BTC", activeBalance: "Infinity" }],
    [{ currency: "BTC", activeBalance: "9007199254740992" }],
    [{ currency: "BAD-ASSET", activeBalance: "1" }],
    [{ currency: "BTC" }],
    Array.from({ length: 501 }, (_, i) => ({ currency: `A${i}`, activeBalance: "1" })),
  ]) assert.throws(() => parseNobitexWallets(wallets));
});

test("a valid empty exchange snapshot remains distinguishable from an invalid response", () => {
  assert.deepEqual(parseWallexBalanceMap({}), []);
  assert.deepEqual(parseNobitexWallets([]), []);
  assert.throws(() => parseWallexBalanceMap(null));
  assert.throws(() => parseNobitexWallets({}));
});
