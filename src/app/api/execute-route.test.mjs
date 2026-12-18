import test from "node:test";
import assert from "node:assert/strict";

// If malformed input reaches persistence, the deliberately unavailable DB makes the test fail closed.
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";
const { POST, executePost } = await import("./execute/route.ts");
const { PGlite } = await import("@electric-sql/pglite");
const { drizzle } = await import("drizzle-orm/pglite");
const { eq, sql } = await import("drizzle-orm");
const schema = await import("../../db/schema.ts");
const { initializeAppSchema } = await import("../../lib/schema-initializer.ts");
const { recordTelegramPaperExecution } = await import("../../lib/telegram-paper-execution.ts");

function request(body, contentType = "application/json") {
  return new Request("http://arbix.test/api/execute", {
    method: "POST",
    headers: { "Content-Type": contentType },
    body,
  });
}

test("execute route rejects malformed JSON before database initialization", async () => {
  const response = await POST(request("{"));
  assert.equal(response.status, 400);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await response.json()).ok, false);
});

test("execute route rejects primitive and array JSON bodies before database access", async () => {
  for (const body of ["null", "false", "7", "\"text\"", "[]"]) {
    const response = await POST(request(body));
    assert.equal(response.status, 400, `body ${body} should be rejected`);
    assert.equal((await response.json()).ok, false);
  }
});

test("execute endpoint returns the LIVE hard lock before any execution or network call", async () => {
  let seeded = false;
  const database = {
    transaction: async (callback) => callback(database),
    select: () => ({
      from: () => ({
        for: () => ({ limit: async () => [{ tradingMode: "LIVE", killSwitchActive: false }] }),
        limit: async () => [{ tradingMode: "LIVE", killSwitchActive: false }],
      }),
    }),
  };
  const originalFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error("LIVE lock must prevent all network calls");
  };

  try {
    const response = await executePost(request("{}"), {
      database,
      ensureSeeded: async () => { seeded = true; },
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal((await response.json()).code, "LIVE_EXECUTION_LOCKED");
    assert.equal(seeded, true);
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("execute route fails closed when configuration is missing", async () => {
  let insertCalled = false;
  const response = await executePost(request("{}"), {
    database: (() => {
      const database = {
        transaction: async (callback) => callback(database),
        select: () => ({
          from: () => ({
            for: () => ({ limit: async () => [] }),
            limit: async () => [],
          }),
        }),
        insert: () => {
          insertCalled = true;
          throw new Error("must not insert without config");
        },
      };
      return database;
    })(),
    ensureSeeded: async () => {},
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal((await response.json()).code, "CONFIGURATION_UNAVAILABLE");
  assert.equal(insertCalled, false);
});

function paperExecutionDatabase({
  pnl24h = 0,
  dailyMaxLossIrt = null,
  maxOrderCapitalIrt = 500_000,
  defaultCapitalIrt = 100_000,
} = {}) {
  const config = {
    id: 1,
    tradingMode: "PAPER",
    killSwitchActive: false,
    defaultCapitalIrt,
    maxOrderCapitalIrt,
    dailyMaxLossIrt: dailyMaxLossIrt ?? 350_000,
    autoCompoundProfits: false,
    telegramAutoSend: false,
  };
  let selectCount = 0;
  let insertedValues;
  const database = {
    transaction: async (callback) => callback(database),
    select: () => {
      selectCount += 1;
      return {
        from: () => ({
          for: () => ({ limit: async () => [config] }),
          limit: async () => [config],
          where: async () => [{ pnl24h }],
        }),
      };
    },
    insert: () => ({
      values: (values) => {
        insertedValues = values;
        return { returning: async () => [{ ...values, id: 42 }] };
      },
    }),
  };
  return { database, get insertedValues() { return insertedValues; }, get selectCount() { return selectCount; } };
}

test("PAPER execution persists only a simulated record after aggregate risk checks", async () => {
  const fixture = paperExecutionDatabase();
  const response = await executePost(request(JSON.stringify({
    capitalIrt: 100_000,
    grossProfitIrt: 1_000,
    totalFeeIrt: 100,
    slippageIrt: 50,
  })), {
    database: fixture.database,
    ensureSeeded: async () => {},
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(body.execution.status, "SIMULATED");
  assert.equal(body.execution.netProfitIrt, 850);
  assert.deepEqual(body.exchangeOrderIds, []);
  assert.equal(fixture.insertedValues.status, "SIMULATED");
  assert.equal(fixture.insertedValues.telegramStatus, "SIMULATED");
  assert.equal(fixture.selectCount, 2);
});

test("PAPER loss aggregate includes only recent simulated PAPER executions", async () => {
  const pglite = new PGlite();
  await initializeAppSchema({ query: (statement) => pglite.exec(statement) });
  const database = drizzle(pglite, { schema });
  try {
    await database.insert(schema.arbixConfig).values({
      defaultCapitalIrt: 100_000,
      maxOrderCapitalIrt: 500_000,
      dailyMaxLossIrt: 5_000,
      telegramAutoSend: false,
    });
    const baseTrade = {
      mode: "PAPER",
      strategyType: "twoway",
      strategyLabel: "integration test",
      path: "IRT -> BTC",
      coin: "BTC",
      capitalIrt: 100_000,
      grossProfitIrt: 0,
      totalFeeIrt: 0,
      slippageIrt: 0,
      netProfitPct: 0,
      status: "SIMULATED",
      telegramSent: false,
      telegramStatus: "SIMULATED",
    };
    await database.insert(schema.arbixExecutions).values([
      { ...baseTrade, netProfitIrt: -10_000, executedAt: new Date(Date.now() - 48 * 60 * 60 * 1000) },
      { ...baseTrade, netProfitIrt: -1_000, executedAt: new Date(Date.now() - 60 * 60 * 1000) },
      { ...baseTrade, mode: "LIVE", netProfitIrt: -100_000, executedAt: new Date() },
      { ...baseTrade, status: "FILLED", netProfitIrt: -100_000, executedAt: new Date() },
    ]);

    const allowed = await executePost(request("{}"), {
      database,
      ensureSeeded: async () => {},
    });
    assert.equal(allowed.status, 200);

    await database.insert(schema.arbixExecutions).values({
      ...baseTrade,
      netProfitIrt: -4_000,
      executedAt: new Date(),
    });
    const denied = await executePost(request("{}"), {
      database,
      ensureSeeded: async () => {},
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.headers.get("Cache-Control"), "no-store");
  } finally {
    await pglite.close();
  }
});

test("concurrent PAPER executions serialize risk checks with their journal inserts", async () => {
  const pglite = new PGlite();
  await initializeAppSchema({ query: (statement) => pglite.exec(statement) });
  const database = drizzle(pglite, { schema });
  try {
    await database.insert(schema.arbixConfig).values({
      defaultCapitalIrt: 100_000,
      maxOrderCapitalIrt: 500_000,
      dailyMaxLossIrt: 5_000,
      telegramAutoSend: false,
    });
    await database.insert(schema.arbixExecutions).values({
      mode: "PAPER",
      strategyType: "twoway",
      strategyLabel: "concurrency fixture",
      path: "IRT -> BTC",
      coin: "BTC",
      capitalIrt: 100_000,
      grossProfitIrt: -4_000,
      totalFeeIrt: 0,
      slippageIrt: 0,
      netProfitIrt: -4_000,
      netProfitPct: -4,
      executionMs: 1,
      status: "SIMULATED",
      telegramSent: false,
      telegramStatus: "SIMULATED",
    });

    const results = await Promise.all([
      executePost(request(JSON.stringify({ grossProfitIrt: -1_000 })), {
        database,
        ensureSeeded: async () => {},
      }),
      executePost(request(JSON.stringify({ grossProfitIrt: -1_000 })), {
        database,
        ensureSeeded: async () => {},
      }),
    ]);

    assert.deepEqual(results.map((response) => response.status).sort(), [200, 403]);
    const persisted = await database
      .select({ count: sql`count(*)::int` })
      .from(schema.arbixExecutions)
      .where(eq(schema.arbixExecutions.mode, "PAPER"));
    assert.equal(persisted[0].count, 2, "only the first request crossing the loss boundary is recorded");
  } finally {
    await pglite.close();
  }
});

test("API and Telegram PAPER requests share one serialized loss-limit boundary", async () => {
  const pglite = new PGlite();
  await initializeAppSchema({ query: (statement) => pglite.exec(statement) });
  const database = drizzle(pglite, { schema });
  try {
    await database.insert(schema.arbixConfig).values({
      defaultCapitalIrt: 100_000,
      maxOrderCapitalIrt: 500_000,
      dailyMaxLossIrt: 5_000,
      telegramAutoSend: false,
    });
    await database.insert(schema.arbixExecutions).values({
      mode: "PAPER",
      strategyType: "twoway",
      strategyLabel: "cross-channel fixture",
      path: "IRT -> BTC",
      coin: "BTC",
      capitalIrt: 100_000,
      grossProfitIrt: -4_000,
      totalFeeIrt: 0,
      slippageIrt: 0,
      netProfitIrt: -4_000,
      netProfitPct: -4,
      executionMs: 1,
      status: "SIMULATED",
      telegramSent: false,
      telegramStatus: "SIMULATED",
    });

    const [apiResponse, telegramResult] = await Promise.all([
      executePost(request(JSON.stringify({ grossProfitIrt: -1_000 })), {
        database,
        ensureSeeded: async () => {},
      }),
      recordTelegramPaperExecution(database, { grossProfitIrt: -1_000 }),
    ]);
    const apiAllowed = apiResponse.status === 200;
    const telegramAllowed = telegramResult.kind === "executed";
    assert.equal(Number(apiAllowed) + Number(telegramAllowed), 1);
    if (!apiAllowed) assert.equal(apiResponse.status, 403);
    if (!telegramAllowed) assert.equal(telegramResult.rejection.reason, "DAILY_LOSS_LIMIT");

    const persisted = await database
      .select({ count: sql`count(*)::int` })
      .from(schema.arbixExecutions)
      .where(eq(schema.arbixExecutions.mode, "PAPER"));
    assert.equal(persisted[0].count, 2);
  } finally {
    await pglite.close();
  }
});

test("PAPER execution fails closed when stored risk controls are non-finite", async () => {
  const fixture = paperExecutionDatabase({ maxOrderCapitalIrt: Infinity });
  const response = await executePost(request("{}"), {
    database: fixture.database,
    ensureSeeded: async () => {},
  });
  assert.equal(response.status, 503);
  assert.equal((await response.json()).code, "INVALID_STORED_RISK_CONFIG");
  assert.equal(fixture.insertedValues, undefined);
  assert.equal(fixture.selectCount, 1);
});

test("PAPER daily-loss guard denies execution based on aggregated recent P&L", async () => {
  const fixture = paperExecutionDatabase({ pnl24h: -5_000, dailyMaxLossIrt: 5_000 });
  const response = await executePost(request("{}"), {
    database: fixture.database,
    ensureSeeded: async () => {},
  });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(fixture.insertedValues, undefined);
  assert.equal(fixture.selectCount, 2);
});

test("execute endpoint marks PAPER kill-switch denials as non-cacheable", async () => {
  const response = await executePost(request("{}"), {
    database: (() => {
      const database = {
        transaction: async (callback) => callback(database),
        select: () => ({
          from: () => ({
            for: () => ({ limit: async () => [{ tradingMode: "PAPER", killSwitchActive: true }] }),
            limit: async () => [{ tradingMode: "PAPER", killSwitchActive: true }],
          }),
        }),
      };
      return database;
    })(),
    ensureSeeded: async () => {},
  });
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("execute route rejects invalid execution fields before database access", async () => {
  const invalidBodies = [
    { grossProfitIrt: "not-money" },
    { strategyType: "unknown" },
    { legs: [{ step: 1, exchange: "other", pair: "BTCIRT", side: "BUY", price: 1 }] },
  ];
  for (const body of invalidBodies) {
    const response = await POST(request(JSON.stringify(body)));
    assert.equal(response.status, 400);
    assert.equal((await response.json()).ok, false);
  }
});

test("execute route rejects oversized JSON requests before database access", async () => {
  const oversized = JSON.stringify({ ignored: "x".repeat(64 * 1024) });
  const response = await POST(request(oversized));
  assert.equal(response.status, 413);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
});

test("oversized requests stay 413 even if cancelling the request stream fails", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("x".repeat(40 * 1024)));
      controller.enqueue(new TextEncoder().encode("x".repeat(40 * 1024)));
    },
    cancel() {
      throw new Error("upstream cancellation failed");
    },
  });
  const streamedRequest = new Request("http://arbix.test/api/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: stream,
    duplex: "half",
  });
  const response = await executePost(streamedRequest, {
    database: {},
    ensureSeeded: async () => { throw new Error("must not seed"); },
  });
  assert.equal(response.status, 413);
});

test("execute route enforces the byte limit while streaming when Content-Length is absent", async () => {
  let seeded = false;
  let databaseTouched = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("x".repeat(40 * 1024)));
      controller.enqueue(new TextEncoder().encode("x".repeat(40 * 1024)));
    },
  });
  const streamedRequest = new Request("http://arbix.test/api/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: stream,
    duplex: "half",
  });
  assert.equal(streamedRequest.headers.has("content-length"), false);

  const response = await executePost(streamedRequest, {
    database: {
      select: () => {
        databaseTouched = true;
        throw new Error("database must not be touched");
      },
    },
    ensureSeeded: async () => { seeded = true; },
  });

  assert.equal(response.status, 413);
  assert.equal(seeded, false);
  assert.equal(databaseTouched, false);
});
