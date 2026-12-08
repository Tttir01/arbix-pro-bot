import test from "node:test";
import assert from "node:assert/strict";

// Force any accidental DB access to fail locally rather than reaching a real service.
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";

const { PATCH } = await import("./route.ts");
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
