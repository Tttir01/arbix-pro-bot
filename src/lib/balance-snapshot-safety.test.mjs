import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = async (relativePath) =>
  readFile(new URL(relativePath, import.meta.url), "utf8");
const { POST: mutateBalanceEndpoint } = await import("../app/api/balances/route.ts");

test("PAPER actions never mutate the read-only exchange balance snapshot", async () => {
  const paperRoutes = [
    "../app/api/execute/route.ts",
    "../app/api/rebalance/route.ts",
    "./telegram-commands.ts",
    "../app/api/balances/route.ts",
  ];

  for (const route of paperRoutes) {
    const contents = await source(route);
    assert.doesNotMatch(
      contents,
      /\.update\(\s*exchangeBalances\s*\)/,
      `${route} must not mutate synced exchange balances`,
    );
  }
});

test("legacy paper-balance mutation endpoint is closed without touching storage", async () => {
  const response = await mutateBalanceEndpoint();
  assert.equal(response.status, 403);
  assert.equal((await response.json()).ok, false);
});

test("new installations do not seed fictional balances into the exchange snapshot table", async () => {
  const seed = await source("./seed.ts");
  assert.doesNotMatch(seed, /insert\(exchangeBalances\)/);
});
