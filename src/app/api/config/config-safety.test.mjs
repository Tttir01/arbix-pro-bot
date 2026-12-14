import test from "node:test";
import assert from "node:assert/strict";

// Force any accidental DB access to fail locally rather than reaching a real service.
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";

const { PATCH, configPatch } = await import("./route.ts");
const { POST: exchangeTestPost } = await import("../exchange-test/route.ts");
const { GET: bridgeScriptGet } = await import("../bridge/script/route.ts");
const { GET: bridgeTermuxGet } = await import("../bridge/termux/route.ts");
const { GET: bridgeWindowsGet } = await import("../bridge/windows-bat/route.ts");
const { POST: browserSyncPost } = await import("../bridge/browser-sync/route.ts");

async function requestPatch(body) {
  return PATCH(
    new Request("http://localhost/api/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    })
  );
}

function mockConfigDependencies({ onPersist = () => {} } = {}) {
  return {
    database: {
      select: () => ({
        from: () => ({
          limit: async () => [{ id: 1, telegramVaultLocked: true, killSwitchActive: false }],
        }),
      }),
      update: () => ({
        set: (patch) => {
          onPersist(patch);
          return { where: async () => {} };
        },
      }),
    },
    ensureSeeded: async () => {},
    dispatchTelegram: async () => { throw new Error("Telegram must not be called"); },
  };
}

test("exchange connectivity endpoint is closed without making a network request", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("network must remain disabled in this test");
  };

  try {
    const response = await exchangeTestPost();
    assert.equal(response.status, 410);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("legacy order bridge installers and quote relay stay closed without network I/O", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("network must remain disabled in this test");
  };

  try {
    const responses = await Promise.all([
      bridgeScriptGet(),
      bridgeTermuxGet(),
      bridgeWindowsGet(),
      browserSyncPost(),
    ]);
    assert.deepEqual(responses.map((response) => response.status), [410, 410, 410, 410]);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("config endpoint rejects LIVE before database access", async () => {
  const response = await requestPatch({ tradingMode: "LIVE" });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "LIVE_EXECUTION_LOCKED");
});

test("config endpoint rejects new exchange credentials before database access", async () => {
  const response = await requestPatch({ wallexApiKey: "never-store-this" });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "EXCHANGE_CREDENTIALS_DISABLED");
});

test("config endpoint refuses to store Telegram secrets without a dedicated vault key", async () => {
  const previous = process.env.ARBIX_VAULT_SECRET;
  delete process.env.ARBIX_VAULT_SECRET;
  let databaseTouched = false;
  try {
    const response = await configPatch(
      new Request("http://localhost/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telegramBotToken: "123456:telegram-test-token" }),
      }),
      {
        database: { select: () => { databaseTouched = true; throw new Error("database must not be reached"); } },
        ensureSeeded: async () => { throw new Error("seeding must not be reached"); },
        dispatchTelegram: async () => { throw new Error("Telegram must not be called"); },
      },
    );
    assert.equal(response.status, 503);
    assert.equal((await response.json()).code, "VAULT_KEY_NOT_CONFIGURED");
    assert.equal(databaseTouched, false);
  } finally {
    if (previous === undefined) delete process.env.ARBIX_VAULT_SECRET;
    else process.env.ARBIX_VAULT_SECRET = previous;
  }
});

test("config route rejects malformed, primitive, and array bodies before storage", async () => {
  for (const rawBody of ["{", "null", "[]", "7", '"text"']) {
    let seeded = false;
    let databaseTouched = false;
    const response = await configPatch(
      new Request("http://localhost/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: rawBody,
      }),
      {
        database: {
          select: () => {
            databaseTouched = true;
            throw new Error("database must not be read");
          },
        },
        ensureSeeded: async () => { seeded = true; },
        dispatchTelegram: async () => { throw new Error("Telegram must not be called"); },
      },
    );
    assert.equal(response.status, 400, `body ${rawBody} should be rejected`);
    assert.equal(seeded, false);
    assert.equal(databaseTouched, false);
  }
});

test("config route rejects overflowing or out-of-range risk settings before persistence", async () => {
  let seeded = false;
  let databaseTouched = false;
  const response = await configPatch(
    new Request("http://localhost/api/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: '{"dailyMaxLossIrt":1e999,"maxOrderCapitalIrt":50000,"defaultCapitalIrt":1e999,"minNetProfitPct":-1,"maxSlippagePct":101,"wallexIrtFeePct":0.5,"cooldownSeconds":1e999}',
    }),
    {
      database: {
        select: () => {
          databaseTouched = true;
          throw new Error("database must not be read for invalid input");
        },
        update: () => {
          databaseTouched = true;
          throw new Error("database must not be written for invalid input");
        },
      },
      ensureSeeded: async () => { seeded = true; },
      dispatchTelegram: async () => { throw new Error("Telegram must not be called"); },
    },
  );

  assert.equal(response.status, 400);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await response.json()).code, "INVALID_CONFIG_NUMBER");
  assert.equal(seeded, false);
  assert.equal(databaseTouched, false);
});

test("config route rejects malformed or oversized credential fields before seeding or database access", async () => {
  for (const body of [
    { telegramBotToken: "x".repeat(513) },
    { telegramChatId: 12345 },
  ]) {
    let seeded = false;
    let databaseTouched = false;
    const response = await configPatch(
      new Request("http://localhost/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      {
        database: {
          select: () => {
            databaseTouched = true;
            throw new Error("database must not be read for invalid credentials");
          },
        },
        ensureSeeded: async () => { seeded = true; },
        dispatchTelegram: async () => { throw new Error("Telegram must not be called"); },
      },
    );
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal((await response.json()).code, "INVALID_CONFIG_SECRET");
    assert.equal(seeded, false);
    assert.equal(databaseTouched, false);
  }
});

test("config route enforces its request byte limit before seeding or DB access", async () => {
  let seeded = false;
  let databaseTouched = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("x".repeat(40 * 1024)));
      controller.enqueue(new TextEncoder().encode("x".repeat(40 * 1024)));
    },
  });
  const response = await configPatch(
    new Request("http://localhost/api/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: stream,
      duplex: "half",
    }),
    {
      database: {
        select: () => {
          databaseTouched = true;
          throw new Error("database must not be touched");
        },
      },
      ensureSeeded: async () => { seeded = true; },
      dispatchTelegram: async () => { throw new Error("Telegram must not be called"); },
    },
  );

  assert.equal(response.status, 413);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await response.json()).code, "CONFIG_BODY_TOO_LARGE");
  assert.equal(seeded, false);
  assert.equal(databaseTouched, false);
});

test("config route rejects insecure gateway URLs before persistence", async () => {
  let seeded = false;
  let databaseTouched = false;
  const response = await configPatch(
    new Request("http://localhost/api/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ telegramApiBaseUrl: "http://gateway.example" }),
    }),
    {
      database: {
        select: () => {
          databaseTouched = true;
          throw new Error("database must not be read for insecure URL");
        },
      },
      ensureSeeded: async () => { seeded = true; },
      dispatchTelegram: async () => { throw new Error("Telegram must not be called"); },
    },
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).code, "INVALID_CONFIG_URL");
  assert.equal(seeded, false);
  assert.equal(databaseTouched, false);
});

test("config route persists valid bounded numeric settings", async () => {
  let persistedPatch;
  const response = await configPatch(
    new Request("http://localhost/api/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        maxOrderCapitalIrt: 50_000,
        wallexIrtFeePct: 0.5,
        dailyMaxLossIrt: 5_000,
        cooldownSeconds: 12,
        wallexBaseUrl: "https://gateway.example/api/",
      }),
    }),
    mockConfigDependencies({ onPersist: (patch) => { persistedPatch = patch; } }),
  );

  assert.equal(response.status, 200);
  assert.equal(persistedPatch.maxOrderCapitalIrt, 50_000);
  assert.equal(persistedPatch.wallexIrtFeePct, 0.5);
  assert.equal(persistedPatch.dailyMaxLossIrt, 5_000);
  assert.equal(persistedPatch.cooldownSeconds, 12);
  assert.equal(persistedPatch.wallexBaseUrl, "https://gateway.example/api");
});
