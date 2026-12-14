import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { initializeAppSchema } from "./schema-initializer.ts";

test("full schema initialization is idempotent and keeps LIVE fail-closed", async () => {
  const database = new PGlite();
  const client = { query: (sql) => database.exec(sql) };

  try {
    // Simulate a legacy installation where duplicate venue/asset rows exist.
    await database.exec(`
      CREATE TABLE exchange_balances (
        id SERIAL PRIMARY KEY, exchange TEXT NOT NULL, asset TEXT NOT NULL,
        free_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
        locked_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      INSERT INTO exchange_balances (exchange, asset, free_amount, locked_amount, updated_at)
      VALUES
        ('wallex', 'BTC', 1, 0, '2025-01-01T00:00:00Z'),
        ('wallex', 'BTC', 2, 0.25, '2025-02-01T00:00:00Z');
    `);
    await initializeAppSchema(client);
    await initializeAppSchema(client);

    const tables = await database.query(`
      SELECT COUNT(*)::int AS count
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name IN (
          'arbix_config', 'exchange_balances', 'arbix_executions',
          'telegram_messages', 'rebalance_transfers', 'arbix_coin_rules',
          'live_order_queue', 'live_order_events'
        )
    `);
    assert.equal(tables.rows[0].count, 8);

    const deduplicatedBalances = await database.query(
      "SELECT exchange, asset, free_amount, locked_amount FROM exchange_balances",
    );
    assert.deepEqual(deduplicatedBalances.rows, [
      { exchange: "wallex", asset: "BTC", free_amount: 2, locked_amount: 0.25 },
    ]);
    await assert.rejects(database.query(
      "INSERT INTO exchange_balances (exchange, asset) VALUES ('wallex', 'BTC')",
    ));

    const journalColumns = await database.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'live_order_queue'
        AND column_name IN ('client_request_id', 'request_hash', 'updated_at')
      ORDER BY column_name
    `);
    assert.deepEqual(journalColumns.rows.map((row) => row.column_name), [
      "client_request_id",
      "request_hash",
      "updated_at",
    ]);
    const eventIdempotencyColumn = await database.query(`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'live_order_events'
        AND column_name = 'event_idempotency_key'
    `);
    assert.deepEqual(eventIdempotencyColumn.rows, [
      { column_name: "event_idempotency_key" },
    ]);

    const journalInsert = await database.query(`
      INSERT INTO live_order_queue (
        client_request_id, request_hash, strategy_type, strategy_label,
        path, coin, capital_irt, expected_net_profit_irt, legs_json, status
      ) VALUES ($1, $2, 'test', 'test', 'A -> B', 'BTC', 1000, 1, '[]', 'PREPARED')
      RETURNING id
    `, ["idempotency-test-001", "a".repeat(64)]);
    const journalId = journalInsert.rows[0].id;
    await database.query(`
      INSERT INTO live_order_events (queue_id, event_type, to_status)
      VALUES ($1, 'INTENT_CREATED', 'PREPARED')
    `, [journalId]);
    await database.query(`
      INSERT INTO live_order_events (
        queue_id, event_type, to_status, event_idempotency_key
      ) VALUES ($1, 'TEST_EVENT', 'PREPARED', 'db-event-key-001')
    `, [journalId]);
    await assert.rejects(database.query(`
      INSERT INTO live_order_events (
        queue_id, event_type, to_status, event_idempotency_key
      ) VALUES ($1, 'DUPLICATE_EVENT', 'PREPARED', 'db-event-key-001')
    `, [journalId]));
    await assert.rejects(database.query(`
      INSERT INTO live_order_queue (
        client_request_id, request_hash, strategy_type, strategy_label,
        path, coin, capital_irt, expected_net_profit_irt, legs_json
      ) VALUES ($1, $2, 'test', 'test', 'A -> B', 'BTC', 1000, 1, '[]')
    `, ["idempotency-test-001", "b".repeat(64)]));
    await assert.rejects(database.query(
      "DELETE FROM live_order_queue WHERE id = $1",
      [journalId],
    ));
    await assert.rejects(database.query(
      "UPDATE live_order_events SET details_json = '{}' WHERE queue_id = $1",
      [journalId],
    ), /append-only/);
    await assert.rejects(database.query(
      "DELETE FROM live_order_events WHERE queue_id = $1",
      [journalId],
    ), /append-only/);
    await assert.rejects(database.query(
      "TRUNCATE TABLE live_order_events",
    ), /append-only/);

    await database.exec(`
      INSERT INTO arbix_config (trading_mode, auto_execute_enabled)
        VALUES ('LIVE', TRUE), ('PAPER', TRUE);
      INSERT INTO arbix_executions (
        strategy_type, strategy_label, path, coin, capital_irt,
        gross_profit_irt, total_fee_irt, slippage_irt, net_profit_irt,
        net_profit_pct
      ) VALUES ('test', 'default status', 'A -> B', 'BTC', 100000, 0, 0, 0, 0, 0);
      INSERT INTO arbix_executions (
        strategy_type, strategy_label, path, coin, capital_irt,
        gross_profit_irt, total_fee_irt, slippage_irt, net_profit_irt,
        net_profit_pct, status
      ) VALUES ('test', 'legacy status', 'A -> B', 'BTC', 100000, 0, 0, 0, 0, 0, 'FILLED');
      INSERT INTO rebalance_transfers (
        from_exchange, to_exchange, asset, network, amount, tx_ref
      ) VALUES ('wallex', 'nobitex', 'USDT', 'TRC20', 1, 'PAPER-SIM-test');
    `);

    // Running the same initializer against an existing schema must normalize
    // stale LIVE config while preserving historical execution rows.
    await initializeAppSchema(client);

    const configs = await database.query(
      "SELECT trading_mode, auto_execute_enabled FROM arbix_config ORDER BY id"
    );
    assert.deepEqual(configs.rows, [
      { trading_mode: "PAPER", auto_execute_enabled: false },
      { trading_mode: "PAPER", auto_execute_enabled: true },
    ]);

    const executionRows = await database.query(
      "SELECT status FROM arbix_executions ORDER BY id"
    );
    assert.deepEqual(executionRows.rows, [
      { status: "SIMULATED" },
      { status: "FILLED" },
    ]);

    const transferRows = await database.query(
      "SELECT status FROM rebalance_transfers"
    );
    assert.deepEqual(transferRows.rows, [{ status: "SIMULATED" }]);
  } finally {
    await database.close();
  }
});
