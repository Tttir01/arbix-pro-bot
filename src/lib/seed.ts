import { db } from "@/db";
import {
  arbixConfig,
  arbixExecutions,
  telegramMessages,
  rebalanceTransfers,
  arbixCoinRules,
} from "@/db/schema";
import crypto from "crypto";
import { count, eq } from "drizzle-orm";
import { buildArbixTelegramReport } from "./format";
import { decryptSecret, encryptSecret } from "./vault";
import { ensureSchemaTablesExist } from "./auto-migrate";

let seedInFlight: Promise<void> | null = null;

export async function ensureArbixSeeded(): Promise<void> {
  if (seedInFlight) return seedInFlight;

  seedInFlight = (async () => {
    try {
      await ensureSchemaTablesExist();
      const existingConfigs = await db.select().from(arbixConfig).limit(1);

      if (existingConfigs.length === 0) {
        await db.insert(arbixConfig).values({
          tradingMode: "PAPER",
          defaultCapitalIrt: 100_000,
          minNetProfitPct: 0.25,
          maxSlippagePct: 0.12,
          autoExecuteEnabled: false,
          enableTriangularWallex: true,
          enableTriangularNobitex: true,
          enableTwoWay: true,
          wallexIrtFeePct: 0.2,
          wallexUsdtFeePct: 0.13,
          nobitexIrtFeePct: 0.22,
          nobitexUsdtFeePct: 0.13,
          wallexApiKey: encryptSecret(process.env.WALLEX_API_KEY ?? ""),
          nobitexApiToken: encryptSecret(process.env.NOBITEX_API_TOKEN ?? ""),
          telegramBotToken: encryptSecret(process.env.TELEGRAM_BOT_TOKEN ?? ""),
          telegramChatId: encryptSecret(process.env.TELEGRAM_CHAT_ID ?? ""),
          telegramAutoSend: true,
          telegramVaultLocked: true,
          syncCoinCapitalsToGlobal: true,
          bridgeAuthToken: `arbix_br_${crypto.randomBytes(16).toString("hex")}`,
        });
      } else {
        // Ensure existing Chat ID, Bot Token, and API keys are encrypted at rest in DB
        const row = existingConfigs[0];
        const storedTgToken = (row.telegramBotToken ?? "").trim();
        const storedTgChat = (row.telegramChatId ?? "").trim();
        const storedWlx = (row.wallexApiKey ?? "").trim();
        const storedNbx = (row.nobitexApiToken ?? "").trim();
        const rawTgToken =
          (storedTgToken.startsWith("enc:v1:") ? decryptSecret(storedTgToken) : storedTgToken) ||
          (process.env.TELEGRAM_BOT_TOKEN ?? "").trim();
        const rawTgChat =
          (storedTgChat.startsWith("enc:v1:") ? decryptSecret(storedTgChat) : storedTgChat) ||
          (process.env.TELEGRAM_CHAT_ID ?? "").trim();
        const rawWlx =
          (storedWlx.startsWith("enc:v1:") ? decryptSecret(storedWlx) : storedWlx) ||
          (process.env.WALLEX_API_KEY ?? "").trim();
        const rawNbx =
          (storedNbx.startsWith("enc:v1:") ? decryptSecret(storedNbx) : storedNbx) ||
          (process.env.NOBITEX_API_TOKEN ?? "").trim();

        const needsVaultUpgrade =
          (rawTgToken && !storedTgToken.startsWith("enc:v1:")) ||
          (rawTgChat && !storedTgChat.startsWith("enc:v1:")) ||
          (rawWlx && !storedWlx.startsWith("enc:v1:")) ||
          (rawNbx && !storedNbx.startsWith("enc:v1:"));

        const needsBridgeToken = !(row.bridgeAuthToken ?? "").trim();
        if (needsVaultUpgrade || needsBridgeToken) {
          await db
            .update(arbixConfig)
            .set({
              ...(needsVaultUpgrade
                ? {
                    telegramBotToken: encryptSecret(rawTgToken),
                    telegramChatId: encryptSecret(rawTgChat),
                    wallexApiKey: encryptSecret(rawWlx),
                    nobitexApiToken: encryptSecret(rawNbx),
                  }
                : {}),
              ...(needsBridgeToken
                ? {
                    bridgeAuthToken: `arbix_br_${crypto
                      .randomBytes(16)
                      .toString("hex")}`,
                  }
                : {}),
              updatedAt: new Date(),
            })
            .where(eq(arbixConfig.id, row.id));
        }
      }

      // Do not seed paper/demo balances into exchangeBalances. That table is the
      // read-only exchange snapshot consumed by wallet displays and risk gates.

      const [{ value: execCount }] = await db
        .select({ value: count() })
        .from(arbixExecutions);

      if (execCount === 0) {
        const now = Date.now();
        const min = 60 * 1000;

        const seedTrades = [
          {
            mode: "PAPER",
            strategyType: "twoway",
            strategyLabel: "دوطرفه (والکس ↔ نوبیتکس)",
            path: "والکس (خرید USDT/IRT) → نوبیتکس (فروش USDT/IRT)",
            coin: "USDT",
            capitalIrt: 25_000_000,
            grossProfitIrt: 192_500,
            totalFeeIrt: 105_000,
            slippageIrt: 2_850,
            netProfitIrt: 84_650,
            netProfitPct: 0.34,
            executionMs: 248,
            status: "SIMULATED",
            executedAt: new Date(now - 260 * min),
          },
          {
            mode: "PAPER",
            strategyType: "triangular_nobitex",
            strategyLabel: "مثلثی (نوبیتکس)",
            path: "IRT → USDT → TON → IRT",
            coin: "TON",
            capitalIrt: 18_000_000,
            grossProfitIrt: 176_400,
            totalFeeIrt: 102_600,
            slippageIrt: 2_940,
            netProfitIrt: 70_860,
            netProfitPct: 0.39,
            executionMs: 294,
            status: "SIMULATED",
            executedAt: new Date(now - 185 * min),
          },
          {
            mode: "PAPER",
            strategyType: "twoway",
            strategyLabel: "دوطرفه (نوبیتکس ↔ والکس)",
            path: "نوبیتکس (خرید XRP/IRT) → والکس (فروش XRP/IRT)",
            coin: "XRP",
            capitalIrt: 20_000_000,
            grossProfitIrt: 184_000,
            totalFeeIrt: 84_000,
            slippageIrt: 3_600,
            netProfitIrt: 96_400,
            netProfitPct: 0.48,
            executionMs: 267,
            status: "SIMULATED",
            executedAt: new Date(now - 115 * min),
          },
          {
            mode: "PAPER",
            strategyType: "triangular_wallex",
            strategyLabel: "مثلثی (والکس)",
            path: "IRT → TRX → USDT → IRT",
            coin: "TRX",
            capitalIrt: 15_000_000,
            grossProfitIrt: 141_000,
            totalFeeIrt: 79_500,
            slippageIrt: 2_450,
            netProfitIrt: 59_050,
            netProfitPct: 0.39,
            executionMs: 289,
            status: "SIMULATED",
            executedAt: new Date(now - 54 * min),
          },
          // Exact execution record matching the user's Arbix Pro report!
          {
            mode: "PAPER",
            strategyType: "triangular_wallex",
            strategyLabel: "مثلثی (والکس)",
            path: "IRT → LTC → USDT → IRT",
            coin: "LTC",
            capitalIrt: 18_000_000,
            grossProfitIrt: 181_080,
            totalFeeIrt: 95_400,
            slippageIrt: 3_216,
            netProfitIrt: 82_464,
            netProfitPct: 0.46,
            executionMs: 311,
            status: "SIMULATED",
            executedAt: new Date(now - 11 * min),
          },
        ];

        const insertedRows = await db
          .insert(arbixExecutions)
          .values(
            seedTrades.map((t) => ({
              ...t,
              legsJson: "[]",
              telegramSent: false,
              telegramStatus: "SIMULATED",
            }))
          )
          .returning();

        // Seed matching Telegram outbox messages
        await db.insert(telegramMessages).values(
          insertedRows.map((row) => ({
            executionId: row.id,
            messageText: buildArbixTelegramReport({
              mode: row.mode,
              strategyLabel: row.strategyLabel,
              path: row.path,
              capitalIrt: row.capitalIrt,
              netProfitIrt: row.netProfitIrt,
              netProfitPct: row.netProfitPct,
              totalFeeIrt: row.totalFeeIrt,
              slippageIrt: row.slippageIrt,
              executionMs: row.executionMs,
              status: row.status,
            }),
            deliveryStatus: "SIMULATED",
            createdAt: row.executedAt,
          }))
        );
      }

      const [{ value: coinRuleCount }] = await db
        .select({ value: count() })
        .from(arbixCoinRules);

      if (coinRuleCount === 0) {
        await db.insert(arbixCoinRules).values([
          {
            coin: "LTC",
            nameFa: "لایت‌کوین",
            isEnabled: true,
            autoBotAllowed: true,
            isPinned: true,
            customCapitalIrt: 18_000_000,
            minProfitOverridePct: 0.25,
            preferredNetwork: "Litecoin (SegWit)",
            networkFeeAsset: 0.001,
            transferMinutes: 3,
          },
          {
            coin: "USDT",
            nameFa: "تتر",
            isEnabled: true,
            autoBotAllowed: true,
            isPinned: true,
            customCapitalIrt: 25_000_000,
            minProfitOverridePct: 0.22,
            preferredNetwork: "TRC20 (TRON)",
            networkFeeAsset: 1.0,
            transferMinutes: 2,
          },
          {
            coin: "TON",
            nameFa: "تون‌کوین",
            isEnabled: true,
            autoBotAllowed: true,
            isPinned: true,
            customCapitalIrt: 18_000_000,
            minProfitOverridePct: 0.26,
            preferredNetwork: "TON Network",
            networkFeeAsset: 0.05,
            transferMinutes: 1,
          },
          {
            coin: "TRX",
            nameFa: "ترون",
            isEnabled: true,
            autoBotAllowed: true,
            isPinned: false,
            customCapitalIrt: 0,
            minProfitOverridePct: 0,
            preferredNetwork: "TRC20 (TRON)",
            networkFeeAsset: 1.0,
            transferMinutes: 1,
          },
          {
            coin: "XRP",
            nameFa: "ریپل",
            isEnabled: true,
            autoBotAllowed: true,
            isPinned: true,
            customCapitalIrt: 20_000_000,
            minProfitOverridePct: 0.25,
            preferredNetwork: "XRP Ledger",
            networkFeeAsset: 0.25,
            transferMinutes: 1,
          },
          {
            coin: "SOL",
            nameFa: "سولانا",
            isEnabled: true,
            autoBotAllowed: true,
            isPinned: false,
            customCapitalIrt: 0,
            minProfitOverridePct: 0,
            preferredNetwork: "Solana (SPL)",
            networkFeeAsset: 0.008,
            transferMinutes: 1,
          },
          {
            coin: "ETH",
            nameFa: "اتریوم",
            isEnabled: true,
            autoBotAllowed: false,
            isPinned: false,
            customCapitalIrt: 0,
            minProfitOverridePct: 0.35,
            preferredNetwork: "Arbitrum One",
            networkFeeAsset: 0.0004,
            transferMinutes: 2,
          },
          {
            coin: "BTC",
            nameFa: "بیت‌کوین",
            isEnabled: true,
            autoBotAllowed: false,
            isPinned: false,
            customCapitalIrt: 0,
            minProfitOverridePct: 0.38,
            preferredNetwork: "Bitcoin SegWit",
            networkFeeAsset: 0.00005,
            transferMinutes: 15,
          },
          {
            coin: "DOGE",
            nameFa: "دوج‌کوین",
            isEnabled: true,
            autoBotAllowed: true,
            isPinned: false,
            customCapitalIrt: 0,
            minProfitOverridePct: 0,
            preferredNetwork: "Dogecoin Native",
            networkFeeAsset: 4.0,
            transferMinutes: 4,
          },
        ]);
      }

      const [{ value: transferCount }] = await db
        .select({ value: count() })
        .from(rebalanceTransfers);

      if (transferCount === 0) {
        const now = Date.now();
        await db.insert(rebalanceTransfers).values([
          {
            mode: "PAPER",
            fromExchange: "nobitex",
            toExchange: "wallex",
            asset: "USDT",
            network: "TRC20 (TRON)",
            amount: 320,
            networkFeeAsset: 1.0,
            networkFeeIrt: 89_650,
            estimatedMinutes: 2,
            status: "SIMULATED",
            txRef: "PAPER-SIM-TRC20-8841F9",
            createdAt: new Date(now - 3 * 3600 * 1000),
          },
          {
            mode: "PAPER",
            fromExchange: "wallex",
            toExchange: "nobitex",
            asset: "XRP",
            network: "XRP Ledger",
            amount: 95,
            networkFeeAsset: 0.25,
            networkFeeIrt: 47_900,
            estimatedMinutes: 1,
            status: "SIMULATED",
            txRef: "PAPER-SIM-XRPL-4190C2",
            createdAt: new Date(now - 75 * 60 * 1000),
          },
        ]);
      }
    } finally {
      seedInFlight = null;
    }
  })();

  return seedInFlight;
}
