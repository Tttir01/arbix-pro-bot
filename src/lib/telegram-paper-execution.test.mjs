import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";
const { PGlite } = await import("@electric-sql/pglite");
const { drizzle } = await import("drizzle-orm/pglite");
const { eq, sql } = await import("drizzle-orm");
const schema = await import("../db/schema.ts");
const { initializeAppSchema } = await import("./schema-initializer.ts");
const { recordTelegramPaperExecution } = await import("./telegram-paper-execution.ts");
const telegramCommandSource = await readFile(new URL("./telegram-commands.ts", import.meta.url), "utf8");

async function createDatabase(overrides = {}) {
  const pglite = new PGlite();
  await initializeAppSchema({ query: (statement) => pglite.exec(statement) });
  const database = drizzle(pglite, { schema });
  await database.insert(schema.arbixConfig).values({
    defaultCapitalIrt: 100_000,
    maxOrderCapitalIrt: 500_000,
    dailyMaxLossIrt: 5_000,
    telegramAutoSend: false,
    tradingMode: "PAPER",
    ...overrides,
  });
  return { pglite, database };
}

const executionInput = {
  strategyType: "twoway",
  strategyLabel: "Telegram safety test",
  path: "IRT -> BTC",
  coin: "BTC",
  capitalIrt: 100_000,
  grossProfitIrt: -1_000,
  totalFeeIrt: 0,
  slippageIrt: 0,
  netProfitIrt: -1_000,
  estimatedExecutionMs: 300,
  legs: [],
};

test("Telegram confirmation delegates simulation persistence to the serialized risk guard", () => {
  assert.match(telegramCommandSource, /recordTelegramPaperExecution\(db,/);
  assert.doesNotMatch(telegramCommandSource, /insert\(arbixExecutions\)/);
});

test("Telegram PAPER confirmation serializes risk checks with each simulated insert", async () => {
  const { pglite, database } = await createDatabase();
  try {
    await database.insert(schema.arbixExecutions).values({
      mode: "PAPER",
      strategyType: "twoway",
      strategyLabel: "loss-boundary fixture",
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
      recordTelegramPaperExecution(database, executionInput),
      recordTelegramPaperExecution(database, executionInput),
    ]);
    assert.deepEqual(results.map((result) => result.kind === "executed" ? "executed" : result.rejection.reason).sort(), [
      "DAILY_LOSS_LIMIT",
      "executed",
    ]);
    const persisted = await database
      .select({ count: sql`count(*)::int` })
      .from(schema.arbixExecutions)
      .where(eq(schema.arbixExecutions.mode, "PAPER"));
    assert.equal(persisted[0].count, 2);
  } finally {
    await pglite.close();
  }
});

test("Telegram PAPER confirmation rejects excess order capital and unsafe stored limits", async () => {
  const overCap = await createDatabase({ maxOrderCapitalIrt: 80_000 });
  try {
    const result = await recordTelegramPaperExecution(overCap.database, executionInput);
    assert.deepEqual(result, { kind: "rejected", rejection: { reason: "ORDER_CAP_EXCEEDED", capitalIrt: 100_000, maxOrderCapitalIrt: 80_000 } });
    const rows = await overCap.database.select({ count: sql`count(*)::int` }).from(schema.arbixExecutions);
    assert.equal(rows[0].count, 0);
  } finally {
    await overCap.pglite.close();
  }

  const unsafeLimits = await createDatabase({ dailyMaxLossIrt: 4_999 });
  try {
    const result = await recordTelegramPaperExecution(unsafeLimits.database, executionInput);
    assert.deepEqual(result, { kind: "rejected", rejection: { reason: "INVALID_STORED_RISK_CONFIG" } });
    const rows = await unsafeLimits.database.select({ count: sql`count(*)::int` }).from(schema.arbixExecutions);
    assert.equal(rows[0].count, 0);
  } finally {
    await unsafeLimits.pglite.close();
  }
});

test("Telegram PAPER confirmation honors the live lock and kill switch from the locked config row", async () => {
  const { pglite, database } = await createDatabase();
  try {
    await database.update(schema.arbixConfig).set({ tradingMode: "LIVE" });
    const live = await recordTelegramPaperExecution(database, executionInput);
    assert.deepEqual(live, { kind: "rejected", rejection: { reason: "LIVE_EXECUTION_LOCKED" } });

    await database.update(schema.arbixConfig).set({ tradingMode: "PAPER", killSwitchActive: true });
    const stopped = await recordTelegramPaperExecution(database, executionInput);
    assert.deepEqual(stopped, { kind: "rejected", rejection: { reason: "KILL_SWITCH_ACTIVE" } });

    const persisted = await database
      .select({ count: sql`count(*)::int` })
      .from(schema.arbixExecutions);
    assert.equal(persisted[0].count, 0);
  } finally {
    await pglite.close();
  }
});
