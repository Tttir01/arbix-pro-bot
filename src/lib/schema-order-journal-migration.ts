export interface OrderJournalMigrationClient {
  query(sql: string): Promise<unknown>;
}

/** Additive, idempotent schema for a future fail-closed order intent journal. */
export async function applyOrderJournalMigration(
  client: OrderJournalMigrationClient,
): Promise<void> {
  await client.query(`
    ALTER TABLE live_order_queue
      ADD COLUMN IF NOT EXISTS client_request_id TEXT,
      ADD COLUMN IF NOT EXISTS request_hash TEXT,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW()
  `);
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS live_order_queue_client_request_id_uq
    ON live_order_queue (client_request_id)
  `);
  await client.query(`
    CREATE TABLE IF NOT EXISTS live_order_events (
      id SERIAL PRIMARY KEY,
      queue_id INTEGER NOT NULL REFERENCES live_order_queue(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS live_order_events_queue_created_idx
    ON live_order_events (queue_id, created_at)
  `);
}
