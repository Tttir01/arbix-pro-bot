import { db } from "@/db";
import { arbixExecutions } from "@/db/schema";
import { assessPaperExecutionRisk, PaperRiskRejection } from "@/lib/paper-execution-risk";

export type TelegramPaperExecutionResult =
  | { kind: "executed"; execution: typeof arbixExecutions.$inferSelect }
  | { kind: "rejected"; rejection: PaperRiskRejection };

/** Persist a Telegram-requested PAPER simulation under the shared risk boundary. */
export async function recordTelegramPaperExecution(
  database: typeof db,
  input: unknown,
): Promise<TelegramPaperExecutionResult> {
  return database.transaction(async (transaction) => {
    const assessment = await assessPaperExecutionRisk(transaction, input);
    if (!assessment.allowed) {
      return { kind: "rejected", rejection: assessment.rejection };
    }
    const { numbers } = assessment;

    const netProfitPct = Number(
      ((numbers.netProfitIrt / Math.max(1, numbers.capitalIrt)) * 100).toFixed(2),
    );
    const jitter = Math.floor(Math.random() * 25) - 12;
    const executionMs = Math.max(145, numbers.estimatedExecutionMs + jitter);
    const [execution] = await transaction
      .insert(arbixExecutions)
      .values({
        mode: "PAPER",
        strategyType: numbers.strategyType,
        strategyLabel: numbers.strategyLabel,
        path: numbers.path,
        coin: numbers.coin,
        capitalIrt: numbers.capitalIrt,
        grossProfitIrt: numbers.grossProfitIrt,
        totalFeeIrt: numbers.totalFeeIrt,
        slippageIrt: numbers.slippageIrt,
        netProfitIrt: numbers.netProfitIrt,
        netProfitPct,
        executionMs,
        status: "SIMULATED",
        legsJson: JSON.stringify(numbers.legs),
        exchangeOrderIdsJson: "[]",
        telegramSent: true,
        telegramStatus: "SIMULATED",
      })
      .returning();

    return { kind: "executed", execution };
  });
}
