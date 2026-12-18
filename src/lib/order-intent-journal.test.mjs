import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

const { initializeAppSchema } = await import("./schema-initializer.ts");
const schema = await import("../db/schema.ts");
const {
  appendOrderIntentEvent,
  auditOrderIntentJournal,
  createOrderIntent,
  listOrderIntentsForReconciliation,
  MAX_ORDER_INTENT_AUDIT_EVENTS,
  MAX_RECONCILIATION_JSON_CHARS,
  OrderEventIdempotencyConflictError,
  OrderIdempotencyConflictError,
  OrderIntentTransitionError,
} = await import("./order-intent-journal.ts");

const draft = () => ({
  clientRequestId: "paper-test-request-0001",
  strategyType: "triangular_wallex",
  strategyLabel: "PAPER test only",
  path: "IRT -> BTC -> IRT",
  coin: "BTC",
  capitalIrt: 100_000,
  expectedNetProfitIrt: 250,
  legs: [
    { step: 1, exchange: "wallex", pair: "BTCIRT", side: "BUY", price: 1_000 },
    { step: 2, exchange: "wallex", pair: "BTCIRT", side: "SELL", price: 1_002.5 },
  ],
});

async function createTestDatabase() {
  const pglite = new PGlite();
  await initializeAppSchema({ query: (statement) => pglite.exec(statement) });
  return { pglite, db: drizzle(pglite, { schema }) };
}

let testEventSequence = 0;
function recordEvent(database, input) {
  return appendOrderIntentEvent(database, {
    ...input,
    eventIdempotencyKey: input.eventIdempotencyKey ?? `test-event-${++testEventSequence}`,
  });
}

test("order journal is idempotent and binds one request ID to one canonical payload", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const first = await createOrderIntent(db, draft());
    const retry = await createOrderIntent(db, draft());

    assert.equal(first.created, true);
    assert.equal(retry.created, false);
    assert.equal(first.intent.id, retry.intent.id);
    assert.equal(first.intent.status, "PREPARED");

    const changed = draft();
    changed.capitalIrt += 1;
    await assert.rejects(
      createOrderIntent(db, changed),
      OrderIdempotencyConflictError,
    );

    const events = await pglite.query(
      "SELECT event_type, to_status FROM live_order_events WHERE queue_id = $1 ORDER BY id",
      [first.intent.id],
    );
    assert.deepEqual(events.rows, [{ event_type: "INTENT_CREATED", to_status: "PREPARED" }]);
  } finally {
    await pglite.close();
  }
});

test("database keeps intent payload immutable while allowing journal lifecycle transitions", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const { intent } = await createOrderIntent(db, draft());

    await assert.rejects(
      pglite.query("UPDATE live_order_queue SET path = 'IRT -> ETH -> IRT' WHERE id = $1", [intent.id]),
      /intent payload is immutable/,
    );
    await assert.rejects(
      pglite.query("UPDATE live_order_queue SET request_hash = $2 WHERE id = $1", [intent.id, "f".repeat(64)]),
      /intent payload is immutable/,
    );
    await assert.rejects(
      pglite.query("DELETE FROM live_order_queue WHERE id = $1", [intent.id]),
      /intents cannot be deleted/,
    );

    const transition = await recordEvent(db, {
      orderIntentId: intent.id,
      eventType: "SUBMISSION_STARTED",
      nextStatus: "SUBMITTING",
    });
    assert.equal(transition.intent.status, "SUBMITTING");
    assert.deepEqual(await auditOrderIntentJournal(db, intent.id), {
      valid: true,
      eventCount: 2,
    });
  } finally {
    await pglite.close();
  }
});

test("event retries are idempotent and reject reuse with a different payload", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const { intent } = await createOrderIntent(db, draft());
    const eventInput = {
      orderIntentId: intent.id,
      eventIdempotencyKey: "exchange-update-event-001",
      eventType: "SUBMIT_STARTED",
      nextStatus: "SUBMITTING",
      details: { exchange: "wallex", clientOrderId: "client-42" },
    };
    const first = await recordEvent(db, eventInput);
    assert.equal(first.duplicate, false);

    await recordEvent(db, {
      orderIntentId: intent.id,
      eventType: "EXCHANGE_ACCEPTED",
      nextStatus: "SUBMITTED",
    });
    const retry = await recordEvent(db, eventInput);
    assert.equal(retry.duplicate, true);
    assert.equal(retry.intent.status, "SUBMITTED");

    await assert.rejects(recordEvent(db, {
      ...eventInput,
      details: { exchange: "wallex", clientOrderId: "different-client-id" },
    }), OrderEventIdempotencyConflictError);

    const result = await pglite.query(`
      SELECT q.status, COUNT(e.id)::int AS event_count
      FROM live_order_queue q
      LEFT JOIN live_order_events e ON e.queue_id = q.id
      WHERE q.id = $1
      GROUP BY q.id
    `, [intent.id]);
    assert.deepEqual(result.rows[0], { status: "SUBMITTED", event_count: 3 });
  } finally {
    await pglite.close();
  }
});

test("concurrent delivery of the same event creates one lifecycle transition", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const { intent } = await createOrderIntent(db, draft());
    const duplicateDelivery = {
      orderIntentId: intent.id,
      eventIdempotencyKey: "same-concurrent-event-001",
      eventType: "SUBMISSION_STARTED",
      nextStatus: "SUBMITTING",
    };
    const results = await Promise.all([
      recordEvent(db, duplicateDelivery),
      recordEvent(db, duplicateDelivery),
    ]);

    assert.deepEqual(results.map((result) => result.duplicate).sort(), [false, true]);
    const rows = await pglite.query(`
      SELECT q.status, COUNT(e.id)::int AS event_count
      FROM live_order_queue q
      LEFT JOIN live_order_events e ON e.queue_id = q.id
      WHERE q.id = $1 GROUP BY q.id
    `, [intent.id]);
    assert.deepEqual(rows.rows[0], { status: "SUBMITTING", event_count: 2 });
  } finally {
    await pglite.close();
  }
});

test("concurrent retries create one intent and one creation event", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const [first, second] = await Promise.all([
      createOrderIntent(db, draft()),
      createOrderIntent(db, draft()),
    ]);

    assert.deepEqual([first.created, second.created].sort(), [false, true]);
    assert.equal(first.intent.id, second.intent.id);

    const counts = await pglite.query(`
      SELECT
        (SELECT COUNT(*)::int FROM live_order_queue WHERE client_request_id = $1) AS intents,
        (SELECT COUNT(*)::int FROM live_order_events WHERE queue_id = (
          SELECT id FROM live_order_queue WHERE client_request_id = $1
        )) AS events
    `, [draft().clientRequestId]);
    assert.deepEqual(counts.rows[0], { intents: 1, events: 1 });
  } finally {
    await pglite.close();
  }
});

test("ambiguous submission remains unresolved and non-resubmittable across restart", async () => {
  let { pglite, db } = await createTestDatabase();
  try {
    const created = await createOrderIntent(db, draft());
    await recordEvent(db, {
      orderIntentId: created.intent.id,
      eventIdempotencyKey: "restart-submission-start-001",
      eventType: "SUBMISSION_STARTED",
      nextStatus: "SUBMITTING",
    });
    const timeoutEvent = {
      orderIntentId: created.intent.id,
      eventIdempotencyKey: "restart-timeout-event-001",
      eventType: "SUBMISSION_TIMEOUT",
      nextStatus: "UNKNOWN",
      details: { errorCode: "TIMEOUT" },
    };
    await recordEvent(db, timeoutEvent);

    const snapshot = await pglite.dumpDataDir("none");
    await pglite.close();

    pglite = new PGlite({ loadDataDir: snapshot });
    await pglite.waitReady;
    db = drizzle(pglite, { schema });

    const retry = await createOrderIntent(db, draft());
    assert.equal(retry.created, false);
    assert.equal(retry.intent.id, created.intent.id);
    assert.equal(retry.intent.status, "UNKNOWN");

    const replay = await recordEvent(db, timeoutEvent);
    assert.equal(replay.duplicate, true);
    assert.equal(replay.intent.status, "UNKNOWN");

    const [unresolved] = await listOrderIntentsForReconciliation(db);
    assert.equal(unresolved.status, "UNKNOWN");
    assert.equal(unresolved.automaticResubmissionAllowed, false);
    assert.deepEqual(await auditOrderIntentJournal(db, created.intent.id), {
      valid: true,
      eventCount: 3,
    });

    const events = await pglite.query(
      "SELECT event_type, to_status FROM live_order_events WHERE queue_id = $1 ORDER BY id",
      [created.intent.id],
    );
    assert.deepEqual(events.rows, [
      { event_type: "INTENT_CREATED", to_status: "PREPARED" },
      { event_type: "SUBMISSION_STARTED", to_status: "SUBMITTING" },
      { event_type: "SUBMISSION_TIMEOUT", to_status: "UNKNOWN" },
    ]);
  } finally {
    await pglite.close();
  }
});

test("reconciliation inventory is bounded, ordered, read-only, and excludes safe or terminal intents", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const uncertainDraft = draft();
    uncertainDraft.clientRequestId = "reconcile-uncertain-0001";
    const { intent: uncertain } = await createOrderIntent(db, uncertainDraft);
    await recordEvent(db, {
      orderIntentId: uncertain.id,
      eventType: "SUBMIT_STARTED",
      nextStatus: "SUBMITTING",
    });
    await recordEvent(db, {
      orderIntentId: uncertain.id,
      eventType: "OUTCOME_UNKNOWN",
      nextStatus: "UNKNOWN",
    });

    const partialDraft = draft();
    partialDraft.clientRequestId = "reconcile-partial-0001";
    const { intent: partial } = await createOrderIntent(db, partialDraft);
    for (const nextStatus of ["SUBMITTING", "SUBMITTED", "PARTIALLY_FILLED"]) {
      await recordEvent(db, {
        orderIntentId: partial.id,
        eventType: `STATE_${nextStatus}`,
        nextStatus,
      });
    }

    const terminalDraft = draft();
    terminalDraft.clientRequestId = "reconcile-terminal-0001";
    const { intent: terminal } = await createOrderIntent(db, terminalDraft);
    await recordEvent(db, {
      orderIntentId: terminal.id,
      eventType: "CANCEL_BEFORE_SUBMIT",
      nextStatus: "CANCELLED",
    });

    const preparedDraft = draft();
    preparedDraft.clientRequestId = "reconcile-prepared-0001";
    const { intent: prepared } = await createOrderIntent(db, preparedDraft);

    await pglite.query(
      "UPDATE live_order_queue SET updated_at = $1 WHERE id = $2",
      ["2026-01-01T00:00:00Z", uncertain.id],
    );
    await pglite.query(
      "UPDATE live_order_queue SET updated_at = $1 WHERE id = $2",
      ["2026-01-02T00:00:00Z", partial.id],
    );

    const inventory = await listOrderIntentsForReconciliation(db);
    assert.deepEqual(inventory.map(({ id, status }) => ({ id, status })), [
      { id: uncertain.id, status: "UNKNOWN" },
      { id: partial.id, status: "PARTIALLY_FILLED" },
    ]);
    assert.ok(inventory.every((intent) => intent.automaticResubmissionAllowed === false));
    assert.deepEqual(await listOrderIntentsForReconciliation(db, 1), [inventory[0]]);

    // Simulate legacy/corrupt rows that predate the immutability trigger.
    await pglite.exec("DROP TRIGGER live_order_queue_immutable_trg ON live_order_queue");
    await pglite.query(
      `UPDATE live_order_queue
       SET client_request_id = repeat('r', 200),
           legs_json = repeat('l', 100000),
           exchange_order_ids_json = repeat('o', 100000)
       WHERE id = $1`,
      [uncertain.id],
    );
    const boundedLegacyRow = (await listOrderIntentsForReconciliation(db, 1))[0];
    assert.equal(boundedLegacyRow.clientRequestId, null);
    assert.equal(boundedLegacyRow.legsJson, "null");
    assert.equal(boundedLegacyRow.exchangeOrderIdsJson, "null");
    assert.equal(boundedLegacyRow.journalDataTruncated, true);
    assert.ok(boundedLegacyRow.legsJson.length <= 4);
    assert.ok(JSON.stringify(boundedLegacyRow).length < MAX_RECONCILIATION_JSON_CHARS * 3);
    await assert.rejects(listOrderIntentsForReconciliation(db, 0), /limit must be/);
    await assert.rejects(listOrderIntentsForReconciliation(db, 201), /limit must be/);

    const unchanged = await pglite.query(
      "SELECT id, status FROM live_order_queue WHERE id = ANY($1::int[]) ORDER BY id",
      [[uncertain.id, partial.id, terminal.id, prepared.id]],
    );
    assert.deepEqual(unchanged.rows.map(({ id, status }) => ({ id, status })), [
      { id: uncertain.id, status: "UNKNOWN" },
      { id: partial.id, status: "PARTIALLY_FILLED" },
      { id: terminal.id, status: "CANCELLED" },
      { id: prepared.id, status: "PREPARED" },
    ]);
  } finally {
    await pglite.close();
  }
});

test("event persistence failure rolls back the matching status update", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const { intent } = await createOrderIntent(db, draft());
    await pglite.exec(`
      ALTER TABLE live_order_events
      ADD CONSTRAINT reject_test_event CHECK (event_type <> 'FORCED_FAILURE')
    `);

    await assert.rejects(recordEvent(db, {
      orderIntentId: intent.id,
      eventType: "FORCED_FAILURE",
      nextStatus: "SUBMITTING",
    }));

    const current = await pglite.query(
      "SELECT status FROM live_order_queue WHERE id = $1",
      [intent.id],
    );
    const events = await pglite.query(
      "SELECT event_type, to_status FROM live_order_events WHERE queue_id = $1 ORDER BY id",
      [intent.id],
    );
    assert.equal(current.rows[0].status, "PREPARED");
    assert.deepEqual(events.rows, [{ event_type: "INTENT_CREATED", to_status: "PREPARED" }]);
  } finally {
    await pglite.close();
  }
});

test("order journal records valid lifecycle transitions atomically and rejects terminal re-entry", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const { intent } = await createOrderIntent(db, draft());
    for (const nextStatus of ["SUBMITTING", "SUBMITTED", "PARTIALLY_FILLED", "FILLED"]) {
      await recordEvent(db, {
        orderIntentId: intent.id,
        eventType: `STATE_${nextStatus}`,
        nextStatus,
        details: {
          exchange: "wallex",
          exchangeOrderId: "order-123",
          errorCode: "raw error text is not a code",
          authorization: "must-not-be-persisted",
        },
      });
    }

    await assert.rejects(
      recordEvent(db, {
        orderIntentId: intent.id,
        eventType: "TRY_REOPEN",
        nextStatus: "SUBMITTED",
      }),
      OrderIntentTransitionError,
    );

    const current = await pglite.query(
      "SELECT status FROM live_order_queue WHERE id = $1",
      [intent.id],
    );
    assert.equal(current.rows[0].status, "FILLED");

    const events = await pglite.query(
      "SELECT to_status, details_json FROM live_order_events WHERE queue_id = $1 ORDER BY id",
      [intent.id],
    );
    assert.equal(events.rows.length, 5);
    assert.deepEqual(events.rows.at(-1), {
      to_status: "FILLED",
      details_json: JSON.stringify({ exchange: "wallex", exchangeOrderId: "order-123" }),
    });
  } finally {
    await pglite.close();
  }
});

test("concurrent lifecycle transitions remain serialized and event history stays contiguous", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const { intent } = await createOrderIntent(db, draft());
    for (const nextStatus of ["SUBMITTING", "SUBMITTED"]) {
      await recordEvent(db, {
        orderIntentId: intent.id,
        eventType: `STATE_${nextStatus}`,
        nextStatus,
      });
    }

    const attempts = await Promise.allSettled([
      recordEvent(db, {
        orderIntentId: intent.id,
        eventType: "CANCEL_REQUESTED",
        nextStatus: "CANCEL_REQUESTED",
      }),
      recordEvent(db, {
        orderIntentId: intent.id,
        eventType: "FILL_CONFIRMED",
        nextStatus: "FILLED",
      }),
    ]);
    assert.ok(attempts.some((result) => result.status === "fulfilled"));
    assert.ok(attempts.every((result) =>
      result.status === "fulfilled" || result.reason instanceof OrderIntentTransitionError,
    ));

    const events = await pglite.query(
      "SELECT from_status, to_status FROM live_order_events WHERE queue_id = $1 ORDER BY id",
      [intent.id],
    );
    assert.equal(events.rows.at(-1).to_status, "FILLED");
    for (let index = 1; index < events.rows.length; index += 1) {
      assert.equal(events.rows[index].from_status, events.rows[index - 1].to_status);
    }

    const current = await pglite.query(
      "SELECT status FROM live_order_queue WHERE id = $1",
      [intent.id],
    );
    assert.equal(current.rows[0].status, events.rows.at(-1).to_status);
  } finally {
    await pglite.close();
  }
});

test("journal audit accepts valid history and detects status drift or broken event chains", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const { intent: intact } = await createOrderIntent(db, draft());
    await recordEvent(db, {
      orderIntentId: intact.id,
      eventType: "SUBMISSION_STARTED",
      nextStatus: "SUBMITTING",
    });
    assert.deepEqual(await auditOrderIntentJournal(db, intact.id), {
      valid: true,
      eventCount: 2,
    });

    const driftDraft = draft();
    driftDraft.clientRequestId = "audit-drift-request-001";
    const { intent: drifted } = await createOrderIntent(db, driftDraft);
    await pglite.query(
      "UPDATE live_order_queue SET status = 'UNKNOWN' WHERE id = $1",
      [drifted.id],
    );
    assert.deepEqual(await auditOrderIntentJournal(db, drifted.id), {
      valid: false,
      issue: "CURRENT_STATUS_DIVERGENCE",
      eventCount: 1,
    });

    const tamperDraft = draft();
    tamperDraft.clientRequestId = "audit-tamper-request-001";
    const { intent: tampered } = await createOrderIntent(db, tamperDraft);
    await pglite.exec("DROP TRIGGER live_order_events_append_only_trg ON live_order_events");
    await pglite.query(
      "UPDATE live_order_events SET to_status = 'FAILED' WHERE queue_id = $1",
      [tampered.id],
    );
    assert.deepEqual(await auditOrderIntentJournal(db, tampered.id), {
      valid: false,
      issue: "BROKEN_EVENT_CHAIN",
      eventCount: 1,
    });

    await pglite.exec("DROP TRIGGER live_order_queue_immutable_trg ON live_order_queue");
    const fingerprintDraft = draft();
    fingerprintDraft.clientRequestId = "audit-payload-fingerprint-001";
    const { intent: fingerprintTampered } = await createOrderIntent(db, fingerprintDraft);
    await pglite.query(
      "UPDATE live_order_queue SET path = repeat('x', 1000000) WHERE id = $1",
      [fingerprintTampered.id],
    );
    assert.deepEqual(await auditOrderIntentJournal(db, fingerprintTampered.id), {
      valid: false,
      issue: "REQUEST_FINGERPRINT_MISMATCH",
      eventCount: 1,
    });

    const creationKeyDraft = draft();
    creationKeyDraft.clientRequestId = "audit-creation-key-001";
    const { intent: creationKeyTampered } = await createOrderIntent(db, creationKeyDraft);
    await pglite.query(
      "UPDATE live_order_events SET event_idempotency_key = 'different-created-key-001' WHERE queue_id = $1",
      [creationKeyTampered.id],
    );
    assert.deepEqual(await auditOrderIntentJournal(db, creationKeyTampered.id), {
      valid: false,
      issue: "INVALID_CREATION_EVENT_KEY",
      eventCount: 1,
    });

    const legacyDraft = draft();
    legacyDraft.clientRequestId = "audit-legacy-event-001";
    const { intent: legacy } = await createOrderIntent(db, legacyDraft);
    await pglite.query(
      "UPDATE live_order_events SET event_idempotency_key = NULL WHERE queue_id = $1",
      [legacy.id],
    );
    assert.deepEqual(await auditOrderIntentJournal(db, legacy.id), {
      valid: false,
      issue: "MISSING_EVENT_IDEMPOTENCY_KEY",
      eventCount: 1,
    });

    const invalidKeyDraft = draft();
    invalidKeyDraft.clientRequestId = "audit-invalid-event-key-001";
    const { intent: invalidKey } = await createOrderIntent(db, invalidKeyDraft);
    await pglite.query(
      "UPDATE live_order_events SET event_idempotency_key = 'bad' WHERE queue_id = $1",
      [invalidKey.id],
    );
    assert.deepEqual(await auditOrderIntentJournal(db, invalidKey.id), {
      valid: false,
      issue: "INVALID_EVENT_IDEMPOTENCY_KEY",
      eventCount: 1,
    });

    const duplicateKeyDraft = draft();
    duplicateKeyDraft.clientRequestId = "audit-duplicate-event-key-001";
    const { intent: duplicateKey } = await createOrderIntent(db, duplicateKeyDraft);
    await recordEvent(db, {
      orderIntentId: duplicateKey.id,
      eventType: "SUBMISSION_STARTED",
      nextStatus: "SUBMITTING",
    });
    await pglite.exec("DROP INDEX live_order_events_idempotency_key_uq");
    await pglite.query(
      "UPDATE live_order_events SET event_idempotency_key = 'duplicate-key-001' WHERE queue_id = $1",
      [duplicateKey.id],
    );
    assert.deepEqual(await auditOrderIntentJournal(db, duplicateKey.id), {
      valid: false,
      issue: "DUPLICATE_EVENT_IDEMPOTENCY_KEY",
      eventCount: 2,
    });
    await assert.rejects(auditOrderIntentJournal(db, 999_999), /not found/);

    const largeDraft = draft();
    largeDraft.clientRequestId = "audit-large-history-request";
    const { intent: largeHistory } = await createOrderIntent(db, largeDraft);
    await pglite.query(
      `INSERT INTO live_order_events
         (queue_id, event_type, from_status, to_status, event_idempotency_key, details_json)
       SELECT $1, 'SYNTHETIC_TEST_EVENT', 'PREPARED', 'SUBMITTING',
              'audit-large-' || seq::text, '{}'
       FROM generate_series(1, $2) AS seq`,
      [largeHistory.id, MAX_ORDER_INTENT_AUDIT_EVENTS],
    );
    assert.deepEqual(await auditOrderIntentJournal(db, largeHistory.id), {
      valid: false,
      issue: "EVENT_HISTORY_TOO_LARGE",
      eventCount: MAX_ORDER_INTENT_AUDIT_EVENTS + 1,
    });
  } finally {
    await pglite.close();
  }
});

test("invalid intents fail before persistence", async () => {
  const { pglite, db } = await createTestDatabase();
  try {
    const invalidCases = [
      ["price", (value) => { value.legs[0].price = Number.NaN; }, /positive, finite/],
      ["price overflow", (value) => { value.legs[0].price = Number.MAX_VALUE; }, /safe numeric range/],
      ["capital overflow", (value) => { value.capitalIrt = Number.MAX_VALUE; }, /safe-range/],
      ["profit overflow", (value) => { value.expectedNetProfitIrt = Number.MAX_VALUE; }, /safe-range/],
      ["unsafe leg step", (value) => { value.legs[0].step = Number.MAX_SAFE_INTEGER + 1; }, /steps must be unique/],
      ["out-of-range leg step", (value) => { value.legs[0].step = 13; }, /steps must be unique/],
    ];

    for (const [label, mutate, error] of invalidCases) {
      const invalid = draft();
      invalid.clientRequestId = `invalid-${String(label).replaceAll(" ", "-")}-request`;
      mutate(invalid);
      await assert.rejects(createOrderIntent(db, invalid), error, label);
    }

    const rows = await pglite.query("SELECT COUNT(*)::int AS count FROM live_order_queue");
    assert.equal(rows.rows[0].count, 0);
  } finally {
    await pglite.close();
  }
});
