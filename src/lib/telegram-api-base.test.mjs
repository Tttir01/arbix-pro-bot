import test from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";
const { answerTelegramCallbackQuery, resolveTelegramApiBase } = await import("./telegram.ts");

test("Telegram API base resolver normalizes valid HTTPS custom gateways", async () => {
  assert.equal(
    await resolveTelegramApiBase(" https://worker.example/telegram/ "),
    "https://worker.example/telegram",
  );
});

test("Telegram callback acknowledgements reject redirects and cancel unread response bodies", async () => {
  const originalFetch = globalThis.fetch;
  let cancelled = false;
  globalThis.fetch = async (_input, init) => {
    assert.equal(init.redirect, "error");
    return new Response(new ReadableStream({ cancel() { cancelled = true; } }));
  };
  try {
    await answerTelegramCallbackQuery({
      callbackQueryId: "callback-123",
      botToken: "123:test-token",
      apiBaseUrl: "https://telegram.test",
    });
    await Promise.resolve();
    assert.equal(cancelled, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Telegram API base resolver ignores insecure and credential-bearing overrides", async () => {
  const originalEnv = process.env.TELEGRAM_API_BASE_URL;
  delete process.env.TELEGRAM_API_BASE_URL;
  try {
    assert.equal(
      await resolveTelegramApiBase("http://attacker.example"),
      "https://api.telegram.org",
    );
    assert.equal(
      await resolveTelegramApiBase("https://user:secret@attacker.example"),
      "https://api.telegram.org",
    );
  } finally {
    if (originalEnv === undefined) delete process.env.TELEGRAM_API_BASE_URL;
    else process.env.TELEGRAM_API_BASE_URL = originalEnv;
  }
});
