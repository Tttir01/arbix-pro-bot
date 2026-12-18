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
    CREATE OR REPLACE FUNCTION live_order_queue_reject_immutable_mutation()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
    BEGIN
      IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'live_order_queue intents cannot be deleted';
      END IF;
      IF ROW(
        NEW.strategy_type,
        NEW.strategy_label,
        NEW.path,
        NEW.coin,
        NEW.capital_irt,
        NEW.expected_net_profit_irt,
        NEW.legs_json,
        NEW.client_request_id,
        NEW.request_hash
      ) IS DISTINCT FROM ROW(
        OLD.strategy_type,
        OLD.strategy_label,
        OLD.path,
        OLD.coin,
        OLD.capital_irt,
        OLD.expected_net_profit_irt,
        OLD.legs_json,
        OLD.client_request_id,
        OLD.request_hash
      ) THEN
        RAISE EXCEPTION 'live_order_queue intent payload is immutable';
      END IF;
      RETURN NEW;
    END;
    $$
  `);
  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'live_order_queue_immutable_trg'
          AND tgrelid = 'live_order_queue'::regclass
      ) THEN
        CREATE TRIGGER live_order_queue_immutable_trg
        BEFORE UPDATE OR DELETE ON live_order_queue
        FOR EACH ROW EXECUTE FUNCTION live_order_queue_reject_immutable_mutation();
      END IF;
    END;
    $$
  `);
  await client.query(`
    CREATE TABLE IF NOT EXISTS live_order_events (
      id SERIAL PRIMARY KEY,
      queue_id INTEGER NOT NULL REFERENCES live_order_queue(id) ON DELETE RESTRICT,
      event_type TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT NOT NULL,
      details_json TEXT NOT NULL DEFAULT '{}',
      event_idempotency_key TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);
  await client.query(`
    ALTER TABLE live_order_events
      ADD COLUMN IF NOT EXISTS event_idempotency_key TEXT
  `);
  await client.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS live_order_events_idempotency_key_uq
    ON live_order_events (queue_id, event_idempotency_key)
  `);
  await client.query(`
    CREATE OR REPLACE FUNCTION live_order_events_reject_mutation()
    RETURNS trigger
    LANGUAGE plpgsql
    AS $$
    BEGIN
      RAISE EXCEPTION 'live_order_events is append-only';
    END;
    $$
  `);
  await client.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'live_order_events_append_only_trg'
          AND tgrelid = 'live_order_events'::regclass
      ) THEN
        CREATE TRIGGER live_order_events_append_only_trg
        BEFORE UPDATE OR DELETE ON live_order_events
        FOR EACH ROW EXECUTE FUNCTION live_order_events_reject_mutation();
      END IF;
      IF NOT EXISTS (
        SELECT 1 FROM pg_trigger
        WHERE tgname = 'live_order_events_no_truncate_trg'
          AND tgrelid = 'live_order_events'::regclass
      ) THEN
        CREATE TRIGGER live_order_events_no_truncate_trg
        BEFORE TRUNCATE ON live_order_events
        FOR EACH STATEMENT EXECUTE FUNCTION live_order_events_reject_mutation();
      END IF;
    END;
    $$
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS live_order_events_queue_created_idx
    ON live_order_events (queue_id, created_at)
  `);
}
