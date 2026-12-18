import test from "node:test";
import assert from "node:assert/strict";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";
process.env.ARBIX_SESSION_SECRET = "local-test-session-secret-at-least-32-characters";
process.env.ARBIX_OWNER_PASSWORD = "local-test-owner-password-123456";

const { POST: telegramPost } = await import("./telegram/route.ts");
const { POST: rebalancePost, PATCH: rebalancePatch } = await import("./rebalance/route.ts");
const { PATCH: coinRulesPatch } = await import("./coin-rules/route.ts");
const { POST: loginPost } = await import("./auth/login/route.ts");
const { POST: cloudPushPost } = await import("./deploy/cloud-push/route.ts");

function request(path, body) {
  return new Request(`https://arbix.test${path}`, {
    method: "POST",
    body,
  });
}

async function assertOversizedRejected(responsePromise, expectedCode) {
  const response = await responsePromise;
  assert.equal(response.status, 413);
  assert.equal((await response.json()).code ?? "Request is too large.", expectedCode);
}

test("Telegram API route rejects oversized input before DB seeding", async () => {
  await assertOversizedRejected(
    telegramPost(request("/api/telegram", " ".repeat(64 * 1024 + 1))),
    "TELEGRAM_BODY_TOO_LARGE",
  );
});

test("Telegram API rejects unsupported actions, unsafe IDs, and oversized commands before DB seeding", async () => {
  const unsupported = await telegramPost(
    request("/api/telegram", JSON.stringify({ action: "unknown" })),
  );
  assert.equal(unsupported.status, 400);
  assert.equal((await unsupported.json()).code, "INVALID_TELEGRAM_ACTION");

  const invalidId = await telegramPost(
    request("/api/telegram", JSON.stringify({ action: "send_execution_report", executionId: "1" })),
  );
  assert.equal(invalidId.status, 400);
  assert.equal((await invalidId.json()).code, "INVALID_EXECUTION_ID");

  const oversizedCommand = await telegramPost(
    request("/api/telegram", JSON.stringify({ action: "bot_command", command: "x".repeat(4_001) })),
  );
  assert.equal(oversizedCommand.status, 400);
  assert.equal((await oversizedCommand.json()).code, "INVALID_TELEGRAM_COMMAND");
});

test("rebalance POST and PATCH reject oversized payloads before DB seeding", async () => {
  const oversized = " ".repeat(16 * 1024 + 1);
  await assertOversizedRejected(
    rebalancePost(request("/api/rebalance", oversized)),
    "REBALANCE_BODY_TOO_LARGE",
  );
  await assertOversizedRejected(
    rebalancePatch(request("/api/rebalance", oversized)),
    "REBALANCE_BODY_TOO_LARGE",
  );
});

test("rebalance rejects invalid simulation fields and transfer IDs before DB seeding", async () => {
  const invalidSimulation = await rebalancePost(
    request("/api/rebalance", JSON.stringify({
      fromExchange: "wallex",
      asset: "USDT",
      amount: Infinity,
      network: "TRC20",
    })),
  );
  assert.equal(invalidSimulation.status, 400);
  assert.equal((await invalidSimulation.json()).code, "INVALID_REBALANCE_INPUT");

  const invalidId = await rebalancePatch(
    request("/api/rebalance", JSON.stringify({ id: "1" })),
  );
  assert.equal(invalidId.status, 400);
  assert.equal((await invalidId.json()).code, "INVALID_REBALANCE_ID");
});

test("coin-rule route rejects unsafe numbers before DB seeding", async () => {
  const response = await coinRulesPatch(
    request("/api/coin-rules", JSON.stringify({ coin: "BTC", customCapitalIrt: Infinity })),
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_COIN_RULE_INPUT");
});

test("coin-rule route rejects unknown and empty patches before DB seeding", async () => {
  for (const body of [
    { coin: "BTC", isEnabled: true, unexpected: "ignored-before" },
    { coin: "BTC" },
  ]) {
    const response = await coinRulesPatch(
      request("/api/coin-rules", JSON.stringify(body)),
    );
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "INVALID_COIN_RULE_INPUT");
  }
});

test("coin-rule route rejects oversized input before DB seeding", async () => {
  await assertOversizedRejected(
    coinRulesPatch(request("/api/coin-rules", " ".repeat(16 * 1024 + 1))),
    "COIN_RULE_BODY_TOO_LARGE",
  );
});

test("login route rejects oversized unauthenticated input", async () => {
  await assertOversizedRejected(
    loginPost(request("/api/auth/login", " ".repeat(8 * 1024 + 1))),
    "Request is too large.",
  );
});

test("cloud deploy route rejects oversized input and credentials before outbound requests", async () => {
  await assertOversizedRejected(
    cloudPushPost(request("/api/deploy/cloud-push", " ".repeat(64 * 1024 + 1))),
    "DEPLOY_BODY_TOO_LARGE",
  );

  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("outbound request must not run");
  };
  try {
    const response = await cloudPushPost(request("/api/deploy/cloud-push", JSON.stringify({ githubToken: "x".repeat(513) })));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).code, "INVALID_DEPLOY_FIELD_LENGTH");
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
