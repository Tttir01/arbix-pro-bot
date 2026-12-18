import test from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";
const {
  POST,
  readTelegramWebhookUpdate,
  MAX_TELEGRAM_WEBHOOK_BODY_BYTES,
} = await import("./telegram/webhook/route.ts");

function requestWithBody(body, headers = {}) {
  return new Request("https://arbix.test/api/telegram/webhook", {
    method: "POST",
    headers,
    body,
  });
}

test("Telegram webhook body reader parses bounded JSON objects", async () => {
  const result = await readTelegramWebhookUpdate(
    requestWithBody(JSON.stringify({ message: { text: "/status" } })),
  );
  assert.deepEqual(result, {
    ok: true,
    update: { message: { text: "/status" } },
  });
});

test("Telegram webhook body reader rejects invalid JSON, UTF-8, and non-object JSON", async () => {
  for (const body of ["{broken", "null", "[]", new Uint8Array([0xc3, 0x28])]) {
    const result = await readTelegramWebhookUpdate(requestWithBody(body));
    assert.deepEqual(result, { ok: false, status: 400, code: "INVALID_WEBHOOK_BODY" });
  }
});

test("authenticated oversized webhook updates are rejected before DB seeding", async () => {
  const originalSecret = process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET;
  process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET = "webhook-secret-for-tests-0123456789abcdef";
  try {
    const response = await POST(
      new Request("https://arbix.test/api/telegram/webhook", {
        method: "POST",
        headers: {
          "x-telegram-bot-api-secret-token": process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET,
        },
        body: " ".repeat(MAX_TELEGRAM_WEBHOOK_BODY_BYTES + 1),
      }),
    );
    assert.equal(response.status, 413);
    assert.equal((await response.json()).code, "WEBHOOK_BODY_TOO_LARGE");
  } finally {
    if (originalSecret === undefined) delete process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET;
    else process.env.ARBIX_TELEGRAM_WEBHOOK_SECRET = originalSecret;
  }
});

test("Telegram webhook body reader enforces its byte limit from headers and streamed bytes", async () => {
  const headerOversize = await readTelegramWebhookUpdate(
    requestWithBody("{}", { "content-length": String(MAX_TELEGRAM_WEBHOOK_BODY_BYTES + 1) }),
  );
  assert.deepEqual(headerOversize, {
    ok: false,
    status: 413,
    code: "WEBHOOK_BODY_TOO_LARGE",
  });

  const streamedOversize = await readTelegramWebhookUpdate(
    requestWithBody(" ".repeat(MAX_TELEGRAM_WEBHOOK_BODY_BYTES + 1)),
  );
  assert.deepEqual(streamedOversize, {
    ok: false,
    status: 413,
    code: "WEBHOOK_BODY_TOO_LARGE",
  });
});
