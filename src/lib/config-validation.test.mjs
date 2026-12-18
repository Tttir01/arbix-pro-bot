import test from "node:test";
import assert from "node:assert/strict";
import {
  isFiniteConfigNumber,
  isSafeConfigCooldown,
  isSafeConfigIrtAmount,
  isSafeConfigPercent,
  getInvalidConfigUrlField,
  getInvalidConfigSecretField,
  normalizeHttpsBaseUrl,
  normalizeHttpsOrigin,
  MAX_CONFIG_COOLDOWN_SECONDS,
  MAX_SAFE_CONFIG_IRT,
} from "./config-validation.ts";

test("configuration numbers reject JSON overflow and non-number values", () => {
  const overflow = JSON.parse('{"value":1e999}').value;
  for (const value of [overflow, Infinity, -Infinity, NaN, "5000", null, {}]) {
    assert.equal(isFiniteConfigNumber(value), false);
    assert.equal(isSafeConfigIrtAmount(value, 5_000), false);
    assert.equal(isSafeConfigCooldown(value), false);
    assert.equal(isSafeConfigPercent(value), false);
  }
  assert.equal(isFiniteConfigNumber(0), true);
});

test("IRT controls remain within safe integer range and enforce minimums", () => {
  assert.equal(isSafeConfigIrtAmount(5_000, 5_000), true);
  assert.equal(isSafeConfigIrtAmount(MAX_SAFE_CONFIG_IRT, 5_000), true);
  assert.equal(isSafeConfigIrtAmount(4_999, 5_000), false);
  assert.equal(isSafeConfigIrtAmount(MAX_SAFE_CONFIG_IRT + 2, 5_000), false);
});

test("percentage settings reject negative, over-100, and non-finite values", () => {
  assert.equal(isSafeConfigPercent(0), true);
  assert.equal(isSafeConfigPercent(100), true);
  assert.equal(isSafeConfigPercent(0.1, 0.1), true);
  assert.equal(isSafeConfigPercent(0.09, 0.1), false);
  assert.equal(isSafeConfigPercent(-0.1), false);
  assert.equal(isSafeConfigPercent(100.01), false);
  assert.equal(isSafeConfigPercent(Infinity), false);
});

test("base URL settings require canonical, credential-free HTTPS endpoints", () => {
  assert.equal(normalizeHttpsBaseUrl(" https://gateway.example/api/ "), "https://gateway.example/api");
  assert.equal(
    normalizeHttpsBaseUrl("https://gateway.example\\api/../v1/"),
    "https://gateway.example/v1",
  );
  for (const value of [
    "http://gateway.example",
    "ftp://gateway.example",
    "https://user:secret@gateway.example",
    "https://gateway.example/api?token=secret",
    "https://gateway.example/api#fragment",
    "not a URL",
    `https://${"x".repeat(2_050)}.example`,
    "",
    null,
  ]) {
    assert.equal(normalizeHttpsBaseUrl(value), null, `value ${String(value).slice(0, 60)} must be rejected`);
  }
  assert.equal(
    getInvalidConfigUrlField({ wallexBaseUrl: "http://gateway.example" }),
    "wallexBaseUrl",
  );
  assert.equal(getInvalidConfigUrlField({ telegramApiBaseUrl: "https://api.telegram.org" }), null);
});

test("credential config fields are type-checked and bounded before encryption or storage", () => {
  assert.equal(getInvalidConfigSecretField({ wallexApiKey: "" }), null);
  assert.equal(getInvalidConfigSecretField({ telegramChatId: "123456" }), null);
  assert.equal(getInvalidConfigSecretField({ wallexApiKey: "x".repeat(4_096) }), null);
  assert.equal(getInvalidConfigSecretField({ telegramBotToken: "x".repeat(513) }), "telegramBotToken");
  assert.equal(getInvalidConfigSecretField({ nobitexApiToken: "x".repeat(4_097) }), "nobitexApiToken");
  assert.equal(getInvalidConfigSecretField({ telegramChatId: 12345 }), "telegramChatId");
  assert.equal(getInvalidConfigSecretField({ telegramBotToken: null }), "telegramBotToken");
});

test("public app URLs used in Telegram Mini-App links must be trusted HTTPS origins", () => {
  assert.equal(normalizeHttpsOrigin("https://arbix.example/"), "https://arbix.example");
  assert.equal(normalizeHttpsOrigin("https://arbix.example:8443/"), "https://arbix.example:8443");
  for (const value of [
    "http://arbix.example",
    "https://user:pass@arbix.example",
    "https://arbix.example/dashboard",
    "https://arbix.example/?next=https://attacker.example",
    "https://arbix.example/#fragment",
  ]) {
    assert.equal(normalizeHttpsOrigin(value), null, `${value} must not be used as an app origin`);
  }
});

test("cooldown remains in the supported non-negative PostgreSQL integer range", () => {
  assert.equal(isSafeConfigCooldown(2), true);
  assert.equal(isSafeConfigCooldown(MAX_CONFIG_COOLDOWN_SECONDS), true);
  assert.equal(isSafeConfigCooldown(1), false);
  assert.equal(isSafeConfigCooldown(MAX_CONFIG_COOLDOWN_SECONDS + 1), false);
});
