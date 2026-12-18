import { db } from "@/db";
import { arbixConfig, arbixExecutions } from "@/db/schema";
import { and, eq, gte, sql } from "drizzle-orm";
import { isSafeConfigIrtAmount } from "@/lib/config-validation";
import { MIN_EXCHANGE_CAPITAL_IRT } from "@/lib/format";
import {
  normalizePaperExecutionNumbers,
  PaperExecutionNumbers,
  PaperExecutionValidationError,
} from "@/lib/paper-execution-validation";

type PaperTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type ArbixConfig = typeof arbixConfig.$inferSelect;

export type PaperRiskRejection =
  | { reason: "LIVE_EXECUTION_LOCKED" | "CONFIGURATION_UNAVAILABLE" | "KILL_SWITCH_ACTIVE" | "INVALID_STORED_RISK_CONFIG" }
  | { reason: "INVALID_EXECUTION"; error: string }
  | { reason: "ORDER_CAP_EXCEEDED"; capitalIrt: number; maxOrderCapitalIrt: number }
  | { reason: "DAILY_LOSS_LIMIT"; dailyMaxLossIrt: number };

export type PaperRiskAssessment =
  | { allowed: false; rejection: PaperRiskRejection }
  | { allowed: true; config: ArbixConfig; numbers: PaperExecutionNumbers };

/**
 * Assess PAPER entry risk inside the caller's transaction. The configuration-row
 * lock serializes route and Telegram checks through the corresponding insert.
 */
export async function assessPaperExecutionRisk(
  transaction: PaperTransaction,
  input: unknown,
): Promise<PaperRiskAssessment> {
  const [config] = await transaction
    .select()
    .from(arbixConfig)
    .for("update")
    .limit(1);

  if (config?.tradingMode === "LIVE") {
    return { allowed: false, rejection: { reason: "LIVE_EXECUTION_LOCKED" } };
  }
  if (!config) {
    return { allowed: false, rejection: { reason: "CONFIGURATION_UNAVAILABLE" } };
  }
  if (config.killSwitchActive) {
    return { allowed: false, rejection: { reason: "KILL_SWITCH_ACTIVE" } };
  }
  if (
    !isSafeConfigIrtAmount(config.defaultCapitalIrt, MIN_EXCHANGE_CAPITAL_IRT) ||
    !isSafeConfigIrtAmount(config.maxOrderCapitalIrt, MIN_EXCHANGE_CAPITAL_IRT) ||
    !isSafeConfigIrtAmount(config.dailyMaxLossIrt, 5_000)
  ) {
    return { allowed: false, rejection: { reason: "INVALID_STORED_RISK_CONFIG" } };
  }

  let numbers: PaperExecutionNumbers;
  try {
    numbers = normalizePaperExecutionNumbers(input, {
      minCapitalIrt: MIN_EXCHANGE_CAPITAL_IRT,
      defaultCapitalIrt: config.defaultCapitalIrt,
    });
  } catch (error) {
    if (error instanceof PaperExecutionValidationError) {
      return {
        allowed: false,
        rejection: { reason: "INVALID_EXECUTION", error: error.message },
      };
    }
    throw error;
  }

  if (numbers.capitalIrt > config.maxOrderCapitalIrt) {
    return {
      allowed: false,
      rejection: {
        reason: "ORDER_CAP_EXCEEDED",
        capitalIrt: numbers.capitalIrt,
        maxOrderCapitalIrt: config.maxOrderCapitalIrt,
      },
    };
  }

  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [dailyPnl] = await transaction
    .select({ pnl24h: sql<number>`coalesce(sum(${arbixExecutions.netProfitIrt}), 0)` })
    .from(arbixExecutions)
    .where(and(
      gte(arbixExecutions.executedAt, dayAgo),
      eq(arbixExecutions.mode, "PAPER"),
      eq(arbixExecutions.status, "SIMULATED"),
    ));
  if (typeof dailyPnl?.pnl24h !== "number" || !Number.isFinite(dailyPnl.pnl24h)) {
    throw new Error("Daily PAPER P&L aggregate is unavailable or invalid");
  }
  if (dailyPnl.pnl24h <= -Math.abs(config.dailyMaxLossIrt)) {
    return {
      allowed: false,
      rejection: { reason: "DAILY_LOSS_LIMIT", dailyMaxLossIrt: config.dailyMaxLossIrt },
    };
  }

  return { allowed: true, config, numbers };
}
