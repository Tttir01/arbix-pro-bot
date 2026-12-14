import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";

// Any accidental DB access must fail against this deliberately unreachable URL.
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";

const { POST: syncBalances } = await import("./bridge/sync/route.ts");
const { POST: ingestBridgeBalances } = await import("./bridge/route.ts");
const { POST: telegramWebhook } = await import("./telegram/webhook/route.ts");
const { GET: telegramOidcBridgeGet, POST: telegramOidcBridgePost } = await import("./telegram/bridge/route.ts");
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

test("OIDC bridges reject oversized and malformed compact tokens before network or DB access", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("network access must remain disabled");
  };
  try {
    const requests = [
      [syncBalances, new Request("http://localhost/api/bridge/sync", { method: "POST", headers: { Authorization: `Bearer ${"a".repeat(16_385)}` } })],
      [telegramOidcBridgeGet, new Request("http://localhost/api/telegram/bridge", { headers: { Authorization: "Bearer not.a.valid!token" } })],
    ];
    for (const [handler, request] of requests) assert.equal((await handler(request)).status, 401);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Telegram command bridge rejects oversized, duplicate, and cursor-inconsistent batches before DB seeding", async () => {
  const originalFetch = globalThis.fetch;
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: "jwk" }), kid: "test-batch-key", alg: "RS256", use: "sig" };
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const signingInput = [
    encode({ alg: "RS256", kid: jwk.kid }),
    encode({
      iss: "https://token.actions.githubusercontent.com",
      aud: "arbix-pro-telegram",
      repository: "Tttir01/arbix-pro-bot",
      ref: "refs/heads/main",
      event_name: "workflow_dispatch",
      exp: now + 300,
      iat: now,
    }),
  ].join(".");
  const token = `${signingInput}.${sign("RSA-SHA256", Buffer.from(signingInput), privateKey).toString("base64url")}`;
  let fetchCalled = false;
  globalThis.fetch = async (input, init) => {
    fetchCalled = true;
    assert.equal(String(input), "https://token.actions.githubusercontent.com/.well-known/jwks");
    assert.equal(init.redirect, "error");
    return new Response(JSON.stringify({ keys: [jwk] }), { status: 200 });
  };

  try {
    for (const payload of [
      { highestUpdateId: 100, updates: Array.from({ length: 101 }, (_, i) => ({ updateId: i, command: "/status" })) },
      { highestUpdateId: 2, updates: [{ updateId: 2, command: "/status" }, { updateId: 2, command: "/menu" }] },
      { highestUpdateId: 4, updates: [{ updateId: 5, command: "/status" }] },
    ]) {
      const response = await telegramOidcBridgePost(new Request("http://localhost/api/telegram/bridge", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }));
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, "INVALID_TELEGRAM_BRIDGE_BATCH");
    }
    assert.equal(fetchCalled, true);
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

test("authenticated oversized balance bridge body is rejected before DB seeding", async () => {
  const originalToken = process.env.ARBIX_BRIDGE_TOKEN;
  process.env.ARBIX_BRIDGE_TOKEN = "bridge-test-secret-with-at-least-32-characters";
  try {
    const response = await ingestBridgeBalances(new Request("http://localhost/api/bridge", {
      method: "POST",
      headers: { "x-arbix-bridge-token": "bridge-test-secret-with-at-least-32-characters" },
      body: " ".repeat(256 * 1024 + 1),
    }));
    assert.equal(response.status, 413);
    assert.equal((await response.json()).code, "BRIDGE_BODY_TOO_LARGE");
  } finally {
    if (originalToken === undefined) delete process.env.ARBIX_BRIDGE_TOKEN;
    else process.env.ARBIX_BRIDGE_TOKEN = originalToken;
  }
});

test("balance-ingest bridge rejects invalid batches before DB seeding", async () => {
  const originalToken = process.env.ARBIX_BRIDGE_TOKEN;
  process.env.ARBIX_BRIDGE_TOKEN = "bridge-test-secret-with-at-least-32-characters";
  try {
    for (const balances of [
      [],
      [{ exchange: "wallex", asset: "BTC", free: 1e308 }],
      [{ exchange: "wallex", asset: "BTC", free: 1 }, { exchange: "wallex", asset: "BTC", free: 2 }],
      Array.from({ length: 501 }, (_, i) => ({ exchange: "wallex", asset: `A${i}`, free: 1 })),
    ]) {
      const response = await ingestBridgeBalances(new Request("http://localhost/api/bridge", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-arbix-bridge-token": "bridge-test-secret-with-at-least-32-characters" },
        body: JSON.stringify({ action: "balance_sync", balances }),
      }));
      assert.equal(response.status, 400);
      assert.equal((await response.json()).code, "INVALID_BALANCE_BATCH");
    }
  } finally {
    if (originalToken === undefined) delete process.env.ARBIX_BRIDGE_TOKEN;
    else process.env.ARBIX_BRIDGE_TOKEN = originalToken;
  }
});

test("balance-ingest bridge rejects weak, oversized, or malformed shared secrets before body processing", async () => {
  const originalToken = process.env.ARBIX_BRIDGE_TOKEN;
  try {
    for (const token of ["short", "a".repeat(31), "a".repeat(513), "a".repeat(31) + "!"]) {
      process.env.ARBIX_BRIDGE_TOKEN = token;
      const response = await ingestBridgeBalances(new Request("http://localhost/api/bridge", {
        method: "POST",
        headers: { "x-arbix-bridge-token": token },
        body: "not valid JSON",
      }));
      assert.equal(response.status, 401);
    }
  } finally {
    if (originalToken === undefined) delete process.env.ARBIX_BRIDGE_TOKEN;
    else process.env.ARBIX_BRIDGE_TOKEN = originalToken;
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

test("Telegram webhook ignores oversized commands before DB seeding", async () => {
  const originalSecret = process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET;
  const secret = "test-webhook-secret-long-enough-for-validation-123";
  process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET = secret;
  try {
    const response = await telegramWebhook(new Request("http://localhost/api/telegram/webhook", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-telegram-bot-api-secret-token": secret },
      body: JSON.stringify({ message: { text: "/status " + "x".repeat(4_000) } }),
    }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true });
  } finally {
    if (originalSecret === undefined) delete process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET;
    else process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET = originalSecret;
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
    const oversizedSecret = await telegramWebhook(new Request("http://localhost/api/telegram/webhook", {
      method: "POST",
      headers: { "x-telegram-bot-api-secret-token": "x".repeat(4_096) },
      body: "not valid JSON",
    }));
    assert.equal(oversizedSecret.status, 401);
  } finally {
    if (originalSecret === undefined) delete process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET;
    else process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET = originalSecret;
  }
});
