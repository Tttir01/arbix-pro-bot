import test from "node:test";
import assert from "node:assert/strict";
import { getTelegramWebhookSettings } from "./telegram-webhook.ts";
import { registerTelegramWebhook } from "./telegram-webhook.ts";

const secret = "a".repeat(40);

test("webhook registration settings require a valid secret and public HTTPS origin", () => {
  const valid = getTelegramWebhookSettings("https://arbix.example/", secret);
  assert.deepEqual(valid, {
    settings: {
      webhookUrl: "https://arbix.example/api/telegram/webhook",
      secretToken: secret,
    },
  });
  assert.equal(getTelegramWebhookSettings("https://arbix.example", "short").settings, undefined);
  assert.equal(getTelegramWebhookSettings("http://arbix.example", secret).settings, undefined);
  assert.equal(getTelegramWebhookSettings("https://user:pass@arbix.example", secret).settings, undefined);
  assert.equal(getTelegramWebhookSettings("https://arbix.example/dashboard", secret).settings, undefined);
  assert.equal(getTelegramWebhookSettings("https://arbix.example/?next=evil", secret).settings, undefined);
  assert.equal(getTelegramWebhookSettings("https://arbix.example/#fragment", secret).settings, undefined);
  assert.equal(getTelegramWebhookSettings("https://service.localhost", secret).settings, undefined);
  assert.equal(getTelegramWebhookSettings("https://127.0.0.1", secret).settings, undefined);
  assert.equal(getTelegramWebhookSettings("https://[::1]", secret).settings, undefined);
  assert.equal(getTelegramWebhookSettings(undefined, secret).settings, undefined);
});

test("Telegram webhook registration uses safe allowed updates and preserves pending updates", async () => {
  const originalFetch = globalThis.fetch;
  let capturedRequest;
  globalThis.fetch = async (input, init) => {
    capturedRequest = { url: String(input), init };
    return new Response(JSON.stringify({ ok: true, result: true }), { status: 200 });
  };

  try {
    const result = await registerTelegramWebhook({
      botToken: "123:test-token",
      apiBaseUrl: "https://telegram.test",
      publicBaseUrl: "https://arbix.example",
      secretToken: secret,
    });

    assert.equal(result.ok, true);
    assert.equal(result.webhookUrl, "https://arbix.example/api/telegram/webhook");
    assert.equal(capturedRequest.url, "https://telegram.test/bot123:test-token/setWebhook");
    assert.equal(capturedRequest.init.redirect, "error");
    assert.deepEqual(JSON.parse(capturedRequest.init.body), {
      url: "https://arbix.example/api/telegram/webhook",
      secret_token: secret,
      allowed_updates: ["message", "callback_query"],
      drop_pending_updates: false,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("webhook registration rejects oversized or malformed Telegram API responses", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(" ".repeat(64 * 1024 + 1), { status: 200 });
  try {
    const result = await registerTelegramWebhook({
      botToken: "123:test-token",
      apiBaseUrl: "https://telegram.test",
      publicBaseUrl: "https://arbix.example",
      secretToken: secret,
    });
    assert.equal(result.ok, false);
    assert.match(result.error, /invalid or oversized/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Telegram webhook errors redact the bot token and webhook secret", async () => {
  const originalFetch = globalThis.fetch;
  const token = "123:very-secret-bot-token";
  const secrets = [token, secret];
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      ok: false,
      description: `rejected ${token} ${secret}`,
    }), { status: 400 });
    const apiError = await registerTelegramWebhook({
      botToken: token,
      apiBaseUrl: "https://telegram.test",
      publicBaseUrl: "https://arbix.example",
      secretToken: secret,
    });
    assert.equal(apiError.ok, false);
    for (const value of secrets) assert.equal(apiError.error.includes(value), false);

    globalThis.fetch = async () => {
      throw new Error(`network failure at https://telegram.test/bot${token}/setWebhook?secret=${secret}`);
    };
    const networkError = await registerTelegramWebhook({
      botToken: token,
      apiBaseUrl: "https://telegram.test",
      publicBaseUrl: "https://arbix.example",
      secretToken: secret,
    });
    assert.equal(networkError.ok, false);
    for (const value of secrets) assert.equal(networkError.error.includes(value), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("invalid webhook configuration never calls Telegram", async () => {
  const originalFetch = globalThis.fetch;
  let fetched = false;
  globalThis.fetch = async () => {
    fetched = true;
    throw new Error("must not be called");
  };

  try {
    const invalidPublicUrl = await registerTelegramWebhook({
      botToken: "123:test-token",
      apiBaseUrl: "https://telegram.test",
      publicBaseUrl: "http://localhost:3000",
      secretToken: secret,
    });
    assert.equal(invalidPublicUrl.ok, false);
    assert.match(invalidPublicUrl.error, /public HTTPS/i);

    const insecureApiBase = await registerTelegramWebhook({
      botToken: "123:test-token",
      apiBaseUrl: "http://telegram.test",
      publicBaseUrl: "https://arbix.example",
      secretToken: secret,
    });
    assert.equal(insecureApiBase.ok, false);
    assert.match(insecureApiBase.error, /valid HTTPS base URL/i);

    const credentialApiBase = await registerTelegramWebhook({
      botToken: "123:test-token",
      apiBaseUrl: "https://user:pass@telegram.test",
      publicBaseUrl: "https://arbix.example",
      secretToken: secret,
    });
    assert.equal(credentialApiBase.ok, false);
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
