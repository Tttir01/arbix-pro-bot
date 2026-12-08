export interface SchemaMigrationQueryClient {
  query(sql: string): Promise<unknown>;
}

/**
 * Repeated, fail-closed schema migration for rollout safety. This module stays
 * dependency-injected so the exact SQL can be exercised against an isolated DB.
 */
export async function applyLiveSafetyMigration(
  client: SchemaMigrationQueryClient
): Promise<void> {
  await client.query(
    "ALTER TABLE arbix_executions ALTER COLUMN status SET DEFAULT 'SIMULATED'"
  );
  await client.query(
    "ALTER TABLE rebalance_transfers ALTER COLUMN status SET DEFAULT 'SIMULATED'"
  );
  await client.query(`
    UPDATE arbix_config
    SET trading_mode = 'PAPER', auto_execute_enabled = FALSE, updated_at = NOW()
    WHERE trading_mode = 'LIVE'
  `);
}
