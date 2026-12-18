import test from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";
const { POST } = await import("./telegram/route.ts");

test("Telegram chat discovery fails before database or network access without a vault key", async () => {
  const previousKey = process.env.ARBIX_VAULT_SECRET;
  const originalFetch = globalThis.fetch;
  delete process.env.ARBIX_VAULT_SECRET;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("Telegram network must not be called");
  };

  try {
    const response = await POST(
      new Request("http://localhost/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "auto_detect_chat_id", botToken: "123456:token" }),
      }),
    );
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "VAULT_KEY_NOT_CONFIGURED");
    assert.equal(fetchCalled, false);
  } finally {
    if (previousKey === undefined) delete process.env.ARBIX_VAULT_SECRET;
    else process.env.ARBIX_VAULT_SECRET = previousKey;
    globalThis.fetch = originalFetch;
  }
});
