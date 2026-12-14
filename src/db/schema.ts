import {
  pgTable,
  serial,
  text,
  doublePrecision,
  integer,
  boolean,
  timestamp,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

export const arbixConfig = pgTable("arbix_config", {
  id: serial("id").primaryKey(),
  tradingMode: text("trading_mode").notNull().default("PAPER"), // "PAPER" | "LIVE"
  defaultCapitalIrt: doublePrecision("default_capital_irt")
    .notNull()
    .default(18_000_000),
  minNetProfitPct: doublePrecision("min_net_profit_pct").notNull().default(0.28),
  maxSlippagePct: doublePrecision("max_slippage_pct").notNull().default(0.12),
  autoExecuteEnabled: boolean("auto_execute_enabled").notNull().default(false),
  enableTriangularWallex: boolean("enable_triangular_wallex")
    .notNull()
    .default(true),
  enableTriangularNobitex: boolean("enable_triangular_nobitex")
    .notNull()
    .default(true),
  enableTwoWay: boolean("enable_two_way").notNull().default(true),
  wallexIrtFeePct: doublePrecision("wallex_irt_fee_pct").notNull().default(0.2),
  wallexUsdtFeePct: doublePrecision("wallex_usdt_fee_pct")
    .notNull()
    .default(0.13),
  nobitexIrtFeePct: doublePrecision("nobitex_irt_fee_pct")
    .notNull()
    .default(0.22),
  nobitexUsdtFeePct: doublePrecision("nobitex_usdt_fee_pct")
    .notNull()
    .default(0.13),
  wallexApiKey: text("wallex_api_key").default(""),
  nobitexApiToken: text("nobitex_api_token").default(""),
  telegramBotToken: text("telegram_bot_token").default(""),
  telegramChatId: text("telegram_chat_id").default(""),
  telegramAutoSend: boolean("telegram_auto_send").notNull().default(true),
  killSwitchActive: boolean("kill_switch_active").notNull().default(false),
  dailyMaxLossIrt: doublePrecision("daily_max_loss_irt")
    .notNull()
    .default(350_000),
  maxOrderCapitalIrt: doublePrecision("max_order_capital_irt")
    .notNull()
    .default(50_000_000),
  cooldownSeconds: integer("cooldown_seconds").notNull().default(12),
  telegramVaultLocked: boolean("telegram_vault_locked").notNull().default(true),
  lastTelegramUpdateId: integer("last_telegram_update_id").notNull().default(0),
  syncCoinCapitalsToGlobal: boolean("sync_coin_capitals_to_global")
    .notNull()
    .default(true),
  autoCompoundProfits: boolean("auto_compound_profits")
    .notNull()
    .default(false),
  spikeAlertThresholdPct: doublePrecision("spike_alert_threshold_pct")
    .notNull()
    .default(0.45),
  lastSpikeAlertAt: timestamp("last_spike_alert_at"),
  wallexBaseUrl: text("wallex_base_url")
    .notNull()
    .default("https://api.wallex.ir"),
  nobitexBaseUrl: text("nobitex_base_url")
    .notNull()
    .default("https://apiv2.nobitex.ir"),
  telegramApiBaseUrl: text("telegram_api_base_url")
    .notNull()
    .default("https://api.telegram.org"),
  bridgeAuthToken: text("bridge_auth_token").default(""),
  lastBridgeHeartbeatAt: timestamp("last_bridge_heartbeat_at"),
  bridgeLiveQuotesJson: text("bridge_live_quotes_json").default(""),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const exchangeBalances = pgTable("exchange_balances", {
  id: serial("id").primaryKey(),
  exchange: text("exchange").notNull(), // "wallex" | "nobitex"
  asset: text("asset").notNull(), // "IRT" | "USDT" | "LTC" | "TRX" | "TON" | "XRP" | "SOL" | "ETH" | "BTC"
  freeAmount: doublePrecision("free_amount").notNull().default(0),
  lockedAmount: doublePrecision("locked_amount").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  exchangeAssetUnique: uniqueIndex("exchange_balances_exchange_asset_uq").on(table.exchange, table.asset),
}));

export const arbixExecutions = pgTable("arbix_executions", {
  id: serial("id").primaryKey(),
  mode: text("mode").notNull().default("PAPER"), // "PAPER" | "LIVE"
  strategyType: text("strategy_type").notNull(), // "triangular_wallex" | "triangular_nobitex" | "twoway"
  strategyLabel: text("strategy_label").notNull(), // e.g. "مثلثی (والکس)" | "مثلثی (نوبیتکس)" | "دوطرفه (والکس ↔ نوبیتکس)"
  path: text("path").notNull(), // e.g. "IRT → LTC → USDT → IRT"
  coin: text("coin").notNull(), // e.g. "LTC"
  capitalIrt: doublePrecision("capital_irt").notNull(),
  grossProfitIrt: doublePrecision("gross_profit_irt").notNull(),
  totalFeeIrt: doublePrecision("total_fee_irt").notNull(),
  slippageIrt: doublePrecision("slippage_irt").notNull(),
  netProfitIrt: doublePrecision("net_profit_irt").notNull(),
  netProfitPct: doublePrecision("net_profit_pct").notNull(),
  executionMs: integer("execution_ms").notNull().default(311),
  status: text("status").notNull().default("SIMULATED"), // PAPER defaults to SIMULATED; legacy exchange statuses are not verification
  legsJson: text("legs_json").notNull().default("[]"),
  exchangeOrderIdsJson: text("exchange_order_ids_json").notNull().default("[]"),
  telegramSent: boolean("telegram_sent").notNull().default(true),
  telegramStatus: text("telegram_status").notNull().default("SIMULATED"),
  executedAt: timestamp("executed_at").defaultNow().notNull(),
});

export const telegramMessages = pgTable("telegram_messages", {
  id: serial("id").primaryKey(),
  executionId: integer("execution_id"),
  messageText: text("message_text").notNull(),
  deliveryStatus: text("delivery_status").notNull().default("SIMULATED"), // "SENT" | "SIMULATED" | "FAILED"
  telegramMessageId: text("telegram_message_id"),
  errorDetail: text("error_detail"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const rebalanceTransfers = pgTable("rebalance_transfers", {
  id: serial("id").primaryKey(),
  mode: text("mode").notNull().default("PAPER"), // "PAPER" | "LIVE"
  fromExchange: text("from_exchange").notNull(), // "wallex" | "nobitex"
  toExchange: text("to_exchange").notNull(), // "wallex" | "nobitex"
  asset: text("asset").notNull(), // "USDT" | "LTC" | "TRX" | "TON" | "XRP" | "IRT" ...
  network: text("network").notNull(), // "TRC20" | "TON" | "Litecoin" | "XRP Ledger" | "SHABA"
  amount: doublePrecision("amount").notNull(),
  networkFeeAsset: doublePrecision("network_fee_asset").notNull().default(0),
  networkFeeIrt: doublePrecision("network_fee_irt").notNull().default(0),
  estimatedMinutes: integer("estimated_minutes").notNull().default(2),
  status: text("status").notNull().default("SIMULATED"), // "SIMULATED" | "SIMULATED_PENDING"; no network transfer
  txRef: text("tx_ref").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const arbixCoinRules = pgTable("arbix_coin_rules", {
  id: serial("id").primaryKey(),
  coin: text("coin").notNull().unique(),
  nameFa: text("name_fa").notNull(),
  isEnabled: boolean("is_enabled").notNull().default(true),
  autoBotAllowed: boolean("auto_bot_allowed").notNull().default(true),
  isPinned: boolean("is_pinned").notNull().default(false),
  customCapitalIrt: doublePrecision("custom_capital_irt").notNull().default(0), // 0 = use global default
  minProfitOverridePct: doublePrecision("min_profit_override_pct")
    .notNull()
    .default(0), // 0 = use global default
  preferredNetwork: text("preferred_network").notNull().default("TRC20"),
  networkFeeAsset: doublePrecision("network_fee_asset").notNull().default(1),
  transferMinutes: integer("transfer_minutes").notNull().default(2),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const liveOrderQueue = pgTable("live_order_queue", {
  id: serial("id").primaryKey(),
  strategyType: text("strategy_type").notNull(),
  strategyLabel: text("strategy_label").notNull(),
  path: text("path").notNull(),
  coin: text("coin").notNull(),
  capitalIrt: doublePrecision("capital_irt").notNull(),
  expectedNetProfitIrt: doublePrecision("expected_net_profit_irt").notNull(),
  legsJson: text("legs_json").notNull(),
  status: text("status").notNull().default("PENDING_BRIDGE"), // "PENDING_BRIDGE" | "FILLED_ON_EXCHANGE" | "FAILED_ON_EXCHANGE" | "EXPIRED"
  exchangeOrderIdsJson: text("exchange_order_ids_json").default("[]"),
  errorMessage: text("error_message"),
  clientRequestId: text("client_request_id"),
  requestHash: text("request_hash"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
}, (table) => ({
  clientRequestIdUnique: uniqueIndex("live_order_queue_client_request_id_uq")
    .on(table.clientRequestId),
}));

export const liveOrderEvents = pgTable("live_order_events", {
  id: serial("id").primaryKey(),
  queueId: integer("queue_id")
    .notNull()
    .references(() => liveOrderQueue.id, { onDelete: "restrict" }),
  eventType: text("event_type").notNull(),
  fromStatus: text("from_status"),
  toStatus: text("to_status").notNull(),
  eventIdempotencyKey: text("event_idempotency_key"),
  detailsJson: text("details_json").notNull().default("{}"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  queueCreatedIdx: index("live_order_events_queue_created_idx")
    .on(table.queueId, table.createdAt),
  eventIdempotencyUnique: uniqueIndex("live_order_events_idempotency_key_uq")
    .on(table.queueId, table.eventIdempotencyKey),
}));

export type ArbixConfigRow = typeof arbixConfig.$inferSelect;
export type ExchangeBalanceRow = typeof exchangeBalances.$inferSelect;
export type ArbixExecutionRow = typeof arbixExecutions.$inferSelect;
export type TelegramMessageRow = typeof telegramMessages.$inferSelect;
export type RebalanceTransferRow = typeof rebalanceTransfers.$inferSelect;
export type ArbixCoinRuleRow = typeof arbixCoinRules.$inferSelect;
export type LiveOrderQueueRow = typeof liveOrderQueue.$inferSelect;
export type LiveOrderEventRow = typeof liveOrderEvents.$inferSelect;
