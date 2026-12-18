import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

async function createTestDatabase() {
  const pglite = new PGlite();
  await initializeAppSchema({ query: (statement) => pglite.exec(statement) });
  return { pglite, db: drizzle(pglite, { schema }) };
}

// Invalid limits must be rejected before the read-only route opens a DB connection.
process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";
const { GET, orderIntentInventoryResponse } = await import("./orders/reconciliation/route.ts");
const { initializeAppSchema } = await import("../../lib/schema-initializer.ts");
const schema = await import("../../db/schema.ts");
const { appendOrderIntentEvent, createOrderIntent } = await import("../../lib/order-intent-journal.ts");

for (const cursor of [
  "not-base64!",
  Buffer.from(JSON.stringify({ id: 0 })).toString("base64url"),
  Buffer.from(JSON.stringify({ id: "1" })).toString("base64url"),
  "x".repeat(257),
]) {
  test(`reconciliation inventory rejects malformed cursor=${JSON.stringify(cursor).slice(0, 40)} before storage access`, async () => {
    const response = await orderIntentInventoryResponse(null, null, cursor);
    assert.equal(response.status, 400);
  });
}

for (const limit of ["0", "-1", "1.5", "NaN", "201", "", "+2", "9".repeat(10_000)]) {
  test(`reconciliation inventory rejects limit=${JSON.stringify(limit)} before storage access`, async () => {
    const response = await GET(new Request(`http://arbix.test/api/orders/reconciliation?limit=${encodeURIComponent(limit)}`));
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  });
}

test("reconciliation inventory reports an unavailable journal without claiming success", async () => {
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    const response = await GET(new Request("http://arbix.test/api/orders/reconciliation?limit=200"));
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal((await response.json()).code, "RECONCILIATION_INVENTORY_UNAVAILABLE");
  } finally {
    console.error = originalConsoleError;
  }
});

test("reconciliation inventory returns unresolved intents without changing journal state", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const draft = (clientRequestId) => ({
      clientRequestId,
      strategyType: "triangular_wallex",
      strategyLabel: "PAPER test only",
      path: "IRT -> BTC -> IRT",
      coin: "BTC",
      capitalIrt: 100_000,
      expectedNetProfitIrt: 500,
      legs: [{ step: 1, exchange: "wallex", pair: "BTCIRT", side: "BUY", price: 100 }],
    });
    const { intent: unresolved } = await createOrderIntent(db, draft("inventory-unresolved-001"));
    const { intent: unresolvedNext } = await createOrderIntent(db, draft("inventory-unresolved-002"));
    const { intent: prepared } = await createOrderIntent(db, draft("inventory-prepared-001"));
    await appendOrderIntentEvent(db, {
      orderIntentId: unresolved.id,
      eventIdempotencyKey: "inventory-event-submit-001",
      eventType: "SUBMISSION_STARTED",
      nextStatus: "SUBMITTING",
    });
    await appendOrderIntentEvent(db, {
      orderIntentId: unresolved.id,
      eventIdempotencyKey: "inventory-event-unknown-001",
      eventType: "SUBMISSION_UNKNOWN",
      nextStatus: "UNKNOWN",
    });
    await appendOrderIntentEvent(db, {
      orderIntentId: unresolvedNext.id,
      eventIdempotencyKey: "inventory-event-submit-002",
      eventType: "SUBMISSION_STARTED",
      nextStatus: "SUBMITTING",
    });
    await appendOrderIntentEvent(db, {
      orderIntentId: unresolvedNext.id,
      eventIdempotencyKey: "inventory-event-unknown-002",
      eventType: "SUBMISSION_UNKNOWN",
      nextStatus: "UNKNOWN",
    });
    await pglite.query(
      "UPDATE live_order_queue SET updated_at = $1 WHERE id = ANY($2::int[])",
      ["2026-01-01T00:00:00Z", [unresolved.id, unresolvedNext.id]],
    );

    const response = await orderIntentInventoryResponse(db, "1");
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
    assert.equal(body.readOnly, true);
    assert.equal(body.snapshotConsistent, false);
    assert.equal(body.automaticResubmissionAllowed, false);
    assert.equal(body.count, 1);
    assert.equal(body.intents[0].id, unresolved.id);
    assert.equal(body.intents[0].automaticResubmissionAllowed, false);
    assert.equal(typeof body.nextCursor, "string");

    const secondResponse = await orderIntentInventoryResponse(db, "1", body.nextCursor);
    const secondBody = await secondResponse.json();
    assert.equal(secondBody.count, 1);
    assert.equal(secondBody.intents[0].id, unresolvedNext.id);
    assert.equal(typeof secondBody.nextCursor, "string");
    const thirdResponse = await orderIntentInventoryResponse(db, "1", secondBody.nextCursor);
    const thirdBody = await thirdResponse.json();
    assert.equal(thirdBody.count, 0);
    assert.equal(thirdBody.nextCursor, null);

    const rows = await pglite.query(
      "SELECT id, status FROM live_order_queue WHERE id = ANY($1::int[]) ORDER BY id",
      [[unresolved.id, unresolvedNext.id, prepared.id]],
    );
    assert.deepEqual(rows.rows, [
      { id: unresolved.id, status: "UNKNOWN" },
      { id: unresolvedNext.id, status: "UNKNOWN" },
      { id: prepared.id, status: "PREPARED" },
    ]);
  } finally {
    await pglite.close();
  }
});
