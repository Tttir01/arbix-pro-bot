import { applyLiveSafetyMigration, type SchemaMigrationQueryClient } from "./schema-safety-migration.ts";
import { applyOrderJournalMigration } from "./schema-order-journal-migration.ts";
import { applyBalanceSnapshotMigration } from "./schema-balance-migration.ts";

/** Creates missing application tables, then applies the fail-closed safety migration. */
export async function initializeAppSchema(
  client: SchemaMigrationQueryClient
): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS arbix_config (
      id SERIAL PRIMARY KEY,
      trading_mode TEXT NOT NULL DEFAULT 'PAPER',
      default_capital_irt DOUBLE PRECISION NOT NULL DEFAULT 50000,
      min_net_profit_pct DOUBLE PRECISION NOT NULL DEFAULT 0.25,
      max_slippage_pct DOUBLE PRECISION NOT NULL DEFAULT 0.12,
      auto_execute_enabled BOOLEAN NOT NULL DEFAULT FALSE,
      enable_triangular_wallex BOOLEAN NOT NULL DEFAULT TRUE,
      enable_triangular_nobitex BOOLEAN NOT NULL DEFAULT TRUE,
      enable_two_way BOOLEAN NOT NULL DEFAULT TRUE,
      wallex_irt_fee_pct DOUBLE PRECISION NOT NULL DEFAULT 0.2,
      wallex_usdt_fee_pct DOUBLE PRECISION NOT NULL DEFAULT 0.13,
      nobitex_irt_fee_pct DOUBLE PRECISION NOT NULL DEFAULT 0.22,
      nobitex_usdt_fee_pct DOUBLE PRECISION NOT NULL DEFAULT 0.13,
      wallex_api_key TEXT DEFAULT '',
      nobitex_api_token TEXT DEFAULT '',
      telegram_bot_token TEXT DEFAULT '',
      telegram_chat_id TEXT DEFAULT '',
      telegram_auto_send BOOLEAN NOT NULL DEFAULT TRUE,
      kill_switch_active BOOLEAN NOT NULL DEFAULT FALSE,
      daily_max_loss_irt DOUBLE PRECISION NOT NULL DEFAULT 350000,
      max_order_capital_irt DOUBLE PRECISION NOT NULL DEFAULT 50000000,
      cooldown_seconds INTEGER NOT NULL DEFAULT 12,
      telegram_vault_locked BOOLEAN NOT NULL DEFAULT TRUE,
      last_telegram_update_id INTEGER NOT NULL DEFAULT 0,
      sync_coin_capitals_to_global BOOLEAN NOT NULL DEFAULT TRUE,
      auto_compound_profits BOOLEAN NOT NULL DEFAULT FALSE,
      spike_alert_threshold_pct DOUBLE PRECISION NOT NULL DEFAULT 0.45,
      last_spike_alert_at TIMESTAMP,
      wallex_base_url TEXT NOT NULL DEFAULT 'https://api.wallex.ir',
      nobitex_base_url TEXT NOT NULL DEFAULT 'https://apiv2.nobitex.ir',
      telegram_api_base_url TEXT NOT NULL DEFAULT 'https://api.telegram.org',
      bridge_auth_token TEXT DEFAULT '',
      last_bridge_heartbeat_at TIMESTAMP,
      bridge_live_quotes_json TEXT DEFAULT '',
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS exchange_balances (
      id SERIAL PRIMARY KEY,
      exchange TEXT NOT NULL,
      asset TEXT NOT NULL,
      free_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      locked_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS arbix_executions (
      id SERIAL PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'PAPER',
      strategy_type TEXT NOT NULL,
      strategy_label TEXT NOT NULL,
      path TEXT NOT NULL,
      coin TEXT NOT NULL,
      capital_irt DOUBLE PRECISION NOT NULL,
      gross_profit_irt DOUBLE PRECISION NOT NULL,
      total_fee_irt DOUBLE PRECISION NOT NULL,
      slippage_irt DOUBLE PRECISION NOT NULL,
      net_profit_irt DOUBLE PRECISION NOT NULL,
      net_profit_pct DOUBLE PRECISION NOT NULL,
      execution_ms INTEGER NOT NULL DEFAULT 311,
      status TEXT NOT NULL DEFAULT 'SIMULATED',
      legs_json TEXT NOT NULL DEFAULT '[]',
      exchange_order_ids_json TEXT NOT NULL DEFAULT '[]',
      telegram_sent BOOLEAN NOT NULL DEFAULT TRUE,
      telegram_status TEXT NOT NULL DEFAULT 'SIMULATED',
      executed_at TIMESTAMP NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS telegram_messages (
      id SERIAL PRIMARY KEY,
      execution_id INTEGER,
      message_text TEXT NOT NULL,
      delivery_status TEXT NOT NULL DEFAULT 'SIMULATED',
      telegram_message_id TEXT,
      error_detail TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS rebalance_transfers (
      id SERIAL PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'PAPER',
      from_exchange TEXT NOT NULL,
      to_exchange TEXT NOT NULL,
      asset TEXT NOT NULL,
      network TEXT NOT NULL,
      amount DOUBLE PRECISION NOT NULL,
      network_fee_asset DOUBLE PRECISION NOT NULL DEFAULT 0,
      network_fee_irt DOUBLE PRECISION NOT NULL DEFAULT 0,
      estimated_minutes INTEGER NOT NULL DEFAULT 2,
      status TEXT NOT NULL DEFAULT 'SIMULATED',
      tx_ref TEXT NOT NULL,
      created_at TIMESTAMP NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS arbix_coin_rules (
      id SERIAL PRIMARY KEY,
      coin TEXT NOT NULL UNIQUE,
      name_fa TEXT NOT NULL,
      is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
      auto_bot_allowed BOOLEAN NOT NULL DEFAULT TRUE,
      is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
      custom_capital_irt DOUBLE PRECISION NOT NULL DEFAULT 0,
      min_profit_override_pct DOUBLE PRECISION NOT NULL DEFAULT 0,
      preferred_network TEXT NOT NULL DEFAULT 'TRC20',
      network_fee_asset DOUBLE PRECISION NOT NULL DEFAULT 1,
      transfer_minutes INTEGER NOT NULL DEFAULT 2,
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS live_order_queue (
      id SERIAL PRIMARY KEY,
      strategy_type TEXT NOT NULL,
      strategy_label TEXT NOT NULL,
      path TEXT NOT NULL,
      coin TEXT NOT NULL,
      capital_irt DOUBLE PRECISION NOT NULL,
      expected_net_profit_irt DOUBLE PRECISION NOT NULL,
      legs_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'PENDING_BRIDGE',
      exchange_order_ids_json TEXT DEFAULT '[]',
      error_message TEXT,
      client_request_id TEXT,
      request_hash TEXT,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
      completed_at TIMESTAMP
    );

  `);
  await applyBalanceSnapshotMigration(client);
  await applyOrderJournalMigration(client);
  await applyLiveSafetyMigration(client);
}
