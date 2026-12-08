import test from "node:test";
import assert from "node:assert/strict";

// Any accidental DB access must fail against this deliberately unreachable URL.
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";

const { POST: syncBalances } = await import("./bridge/sync/route.ts");
const { POST: ingestBridgeBalances } = await import("./bridge/route.ts");
const { POST: telegramWebhook } = await import("./telegram/webhook/route.ts");
const { GET: telegramOidcBridgeGet } = await import("./telegram/bridge/route.ts");
const { ARBIX_INLINE_MENU } = await import("../../lib/telegram-commands.ts");
const { getTelegramBridgeCommandBlockReason } = await import("../../lib/telegram-bridge-safety.ts");

test("Telegram menu callbacks stay usable for safe PAPER actions; LIVE confirm stays blocked", () => {
  const callbacks = ARBIX_INLINE_MENU.flat().map((button) => button.callback_data).filter(Boolean);
  assert.ok(callbacks.length > 0);
  for (const callback of callbacks) {
    assert.equal(getTelegramBridgeCommandBlockReason(callback), null, `${callback} should reach its handler`);
  }
  const menuButtons = new Map(ARBIX_INLINE_MENU.flat().map((button) => [button.callback_data, button.text]));
  assert.match(menuButtons.get("/exec"), /PAPER/);
  assert.match(menuButtons.get("/autoon"), /PAPER/);
  assert.match(menuButtons.get("/rebalance"), /پیشنهاد/);
  assert.match(menuButtons.get("/live"), /غیرفعال/);
  assert.equal(getTelegramBridgeCommandBlockReason("/exec_confirm@arbix_bot"), null);
  assert.equal(getTelegramBridgeCommandBlockReason("/live"), null);
  assert.equal(getTelegramBridgeCommandBlockReason("/live_confirm"), "LIVE_EXECUTION_LOCKED");
  assert.equal(getTelegramBridgeCommandBlockReason("/live_confirm@arbix_bot yes"), "LIVE_EXECUTION_LOCKED");
});

test("wallet-sync route rejects invalid OIDC claims before JWKS network or DB access", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("network access must remain disabled");
  };

  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const token = [
    encode({ alg: "RS256", kid: "test-key" }),
    encode({
      iss: "https://token.actions.githubusercontent.com",
      aud: "arbix-pro-wallet-sync",
      repository: "untrusted/fork",
      ref: "refs/heads/main",
      event_name: "workflow_dispatch",
      exp: now + 300,
      iat: now,
    }),
    "not-a-real-signature",
  ].join(".");

  try {
    const response = await syncBalances(new Request("http://localhost/api/bridge/sync", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    }));
    assert.equal(response.status, 401);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Telegram command bridge rejects untrusted workflow events before JWKS or DB access", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("network access must remain disabled");
  };

  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const token = [
    encode({ alg: "RS256", kid: "test-key" }),
    encode({
      iss: "https://token.actions.githubusercontent.com",
      aud: "arbix-pro-telegram",
      repository: "Tttir01/arbix-pro-bot",
      ref: "refs/heads/main",
      event_name: "pull_request",
      exp: now + 300,
      iat: now,
    }),
    "not-a-real-signature",
  ].join(".");

  try {
    const response = await telegramOidcBridgeGet(new Request("http://localhost/api/telegram/bridge", {
      headers: { Authorization: `Bearer ${token}` },
    }));
    assert.equal(response.status, 401);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("balance-ingest bridge rejects when its shared secret is not configured", async () => {
  const originalToken = process.env.ARBIX_BRIDGE_TOKEN;
  delete process.env.ARBIX_BRIDGE_TOKEN;

  try {
    const response = await ingestBridgeBalances(new Request("http://localhost/api/bridge", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-arbix-bridge-token": "anything" },
      body: "not valid JSON",
    }));
    assert.equal(response.status, 401);
  } finally {
    if (originalToken === undefined) delete process.env.ARBIX_BRIDGE_TOKEN;
    else process.env.ARBIX_BRIDGE_TOKEN = originalToken;
  }
});

test("Telegram webhook rejects a wrong secret before DB access", async () => {
  const originalSecret = process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET;
  process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET = "test-webhook-secret-long-enough-for-validation-123";

  try {
    const response = await telegramWebhook(new Request("http://localhost/api/telegram/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-telegram-bot-api-secret-token": "wrong" },
      body: "not valid JSON",
    }));
    assert.equal(response.status, 401);
  } finally {
    if (originalSecret === undefined) delete process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET;
    else process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET = originalSecret;
  }
});
