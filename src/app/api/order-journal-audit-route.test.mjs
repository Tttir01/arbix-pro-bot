import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

process.env.DATABASE_URL = "postgresql://test:test@127.0.0.1:1/no_database";
const { orderIntentAuditResponse } = await import("./orders/reconciliation/[id]/route.ts");
const { initializeAppSchema } = await import("../../lib/schema-initializer.ts");
const schema = await import("../../db/schema.ts");
const { appendOrderIntentEvent, createOrderIntent } = await import("../../lib/order-intent-journal.ts");

async function createTestDatabase() {
  const pglite = new PGlite();
  await initializeAppSchema({ query: (statement) => pglite.exec(statement) });
  return { pglite, db: drizzle(pglite, { schema }) };
}

for (const id of ["0", "-1", "abc", "1.5", "9007199254740992", "9".repeat(10_000)]) {
  test(`journal audit rejects invalid id=${JSON.stringify(id)} before storage access`, async () => {
    const response = await orderIntentAuditResponse(null, id);
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  });
}

test("journal audit endpoint returns structural results and leaves journal rows untouched", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const { intent } = await createOrderIntent(db, {
      clientRequestId: "route-audit-intent-001",
      strategyType: "triangular_wallex",
      strategyLabel: "PAPER test only",
      path: "IRT -> BTC -> IRT",
      coin: "BTC",
      capitalIrt: 100_000,
      expectedNetProfitIrt: 500,
      legs: [{ step: 1, exchange: "wallex", pair: "BTCIRT", side: "BUY", price: 100 }],
    });
    await appendOrderIntentEvent(db, {
      orderIntentId: intent.id,
      eventIdempotencyKey: "route-audit-event-001",
      eventType: "SUBMISSION_STARTED",
      nextStatus: "SUBMITTING",
    });

    const missingResponse = await orderIntentAuditResponse(db, "999999");
    assert.equal(missingResponse.status, 404);
    assert.equal((await missingResponse.json()).code, "ORDER_INTENT_NOT_FOUND");

    const validResponse = await orderIntentAuditResponse(db, String(intent.id));
    const validBody = await validResponse.json();
    assert.equal(validResponse.status, 200);
    assert.equal(validBody.readOnly, true);
    assert.equal(validBody.exchangeReconciled, false);
    assert.deepEqual(validBody.audit, { valid: true, eventCount: 2 });

    await pglite.query("UPDATE live_order_queue SET status = 'UNKNOWN' WHERE id = $1", [intent.id]);
    const invalidResponse = await orderIntentAuditResponse(db, String(intent.id));
    const invalidBody = await invalidResponse.json();
    assert.equal(invalidBody.audit.valid, false);
    assert.equal(invalidBody.audit.issue, "CURRENT_STATUS_DIVERGENCE");

    const persisted = await pglite.query("SELECT status FROM live_order_queue WHERE id = $1", [intent.id]);
    const events = await pglite.query("SELECT id FROM live_order_events WHERE queue_id = $1", [intent.id]);
    assert.equal(persisted.rows[0].status, "UNKNOWN");
    assert.equal(events.rows.length, 2);
  } finally {
    await pglite.close();
  }
});
