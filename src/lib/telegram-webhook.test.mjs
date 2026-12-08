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
    assert.match(insecureApiBase.error, /API base URL must use HTTPS/i);
    assert.equal(fetched, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
