export interface BalanceSchemaMigrationQueryClient {
  query(statement: string): Promise<unknown>;
}

/** Keep the newest historical row per venue/asset, then enforce snapshot identity. */
export async function applyBalanceSnapshotMigration(client: BalanceSchemaMigrationQueryClient): Promise<void> {
  await client.query(`
    DELETE FROM exchange_balances older
    USING exchange_balances newer
    WHERE older.exchange = newer.exchange
      AND older.asset = newer.asset
      AND (older.updated_at, older.id) < (newer.updated_at, newer.id);

    CREATE UNIQUE INDEX IF NOT EXISTS exchange_balances_exchange_asset_uq
      ON exchange_balances (exchange, asset);
  `);
}
