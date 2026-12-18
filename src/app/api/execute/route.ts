import { safeErrorCategory } from "@/lib/safe-error";
import { readBoundedBytes } from "@/lib/bounded-json";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  arbixConfig,
  arbixExecutions,
} from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import {
  buildArbixTelegramReport,
  formatInt,
  MIN_EXCHANGE_CAPITAL_IRT,
} from "@/lib/format";
import { dispatchTelegramMessage } from "@/lib/telegram";
import {
  normalizePaperExecutionNumbers,
  PaperExecutionValidationError,
} from "@/lib/paper-execution-validation";
import { assessPaperExecutionRisk, PaperRiskRejection } from "@/lib/paper-execution-risk";

export const dynamic = "force-dynamic";

const MAX_EXECUTE_REQUEST_BYTES = 64 * 1024;

function executeJson(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Cache-Control", "no-store");
  return NextResponse.json(body, { ...init, headers });
}

async function readBoundedRequestBody(request: NextRequest): Promise<string | null> {
  const result = await readBoundedBytes(request, MAX_EXECUTE_REQUEST_BYTES);
  if (!result.ok) return result.reason === "too_large" ? null : "";
  return new TextDecoder("utf-8", { fatal: true }).decode(result.bytes);
}

interface ExecuteDependencies {
  database: typeof db;
  ensureSeeded: typeof ensureArbixSeeded;
}

function paperValidationErrorResponse(error: unknown): NextResponse | null {
  if (!(error instanceof PaperExecutionValidationError)) return null;
  return executeJson(
    { ok: false, error: error.message },
    { status: 400, headers: { "Cache-Control": "no-store" } },
  );
}

function paperRiskRejectionResponse(rejection: PaperRiskRejection): NextResponse {
  switch (rejection.reason) {
    case "LIVE_EXECUTION_LOCKED":
      return executeJson(
        {
          ok: false,
          code: rejection.reason,
          error:
            "اجرای LIVE تا تکمیل و تأیید مستقل کنترل‌های idempotency، چرخه سفارش و recovery قفل است. حالت PAPER را انتخاب کنید.",
        },
        { status: 403 },
      );
    case "CONFIGURATION_UNAVAILABLE":
      return executeJson(
        { ok: false, code: rejection.reason, error: "پیکربندی معتبر اجرا در دسترس نیست." },
        { status: 503 },
      );
    case "KILL_SWITCH_ACTIVE":
      return executeJson(
        {
          ok: false,
          error:
            "کلید توقف اضطراری (Kill-Switch) فعال است! برای ثبت سفارش جدید ابتدا قفل ایمنی را از نوار بالا باز کنید.",
        },
        { status: 403 },
      );
    case "INVALID_STORED_RISK_CONFIG":
      return executeJson(
        { ok: false, code: rejection.reason, error: "مقادیر ذخیره‌شدهٔ سپر ریسک معتبر نیستند؛ اجرا متوقف شد." },
        { status: 503 },
      );
    case "INVALID_EXECUTION":
      return executeJson({ ok: false, error: rejection.error }, { status: 400 });
    case "ORDER_CAP_EXCEEDED":
      return executeJson(
        {
          ok: false,
          error: `سرمایه درخواستی (${formatInt(rejection.capitalIrt)} ت) بیشتر از سقف مجاز هر سفارش (${formatInt(rejection.maxOrderCapitalIrt)} ت) در سپر مدیریت ریسک است.`,
        },
        { status: 400 },
      );
    case "DAILY_LOSS_LIMIT":
      return executeJson(
        {
          ok: false,
          error: `سپر محافظ ضرر روزانه فعال شده است (زیان ۲۴ ساعت اخیر به سقف ${formatInt(rejection.dailyMaxLossIrt)} تومان رسیده است).`,
        },
        { status: 403 },
      );
  }
}

export async function executePost(
  request: NextRequest,
  { database, ensureSeeded }: ExecuteDependencies = {
    database: db,
    ensureSeeded: ensureArbixSeeded,
  },
) {
  try {
    const contentLength = request.headers.get("content-length");
    if (contentLength && /^\d+$/.test(contentLength) && Number(contentLength) > MAX_EXECUTE_REQUEST_BYTES) {
      return executeJson(
        { ok: false, error: "حجم درخواست بیش از حد مجاز است" },
        { status: 413, headers: { "Cache-Control": "no-store" } }
      );
    }

    let body: unknown;
    try {
      const rawBody = await readBoundedRequestBody(request);
      if (rawBody === null) {
        return executeJson(
          { ok: false, error: "حجم درخواست بیش از حد مجاز است" },
          { status: 413, headers: { "Cache-Control": "no-store" } }
        );
      }
      body = JSON.parse(rawBody);
    } catch {
      return executeJson(
        { ok: false, error: "درخواست JSON معتبر نیست" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return executeJson(
        { ok: false, error: "بدنهٔ درخواست باید یک شیء JSON باشد" },
        { status: 400, headers: { "Cache-Control": "no-store" } }
      );
    }

    const input = body as Record<string, unknown>;
    try {
      normalizePaperExecutionNumbers(input, {
        minCapitalIrt: MIN_EXCHANGE_CAPITAL_IRT,
      });
    } catch (error) {
      const response = paperValidationErrorResponse(error);
      if (response) return response;
      throw error;
    }

    await ensureSeeded();
    const outcome = await database.transaction(async (transaction) => {
      // The shared guard locks the config row and admits the request only after
      // current mode, kill-switch, order-cap, and rolling-loss checks pass.
      const assessment = await assessPaperExecutionRisk(transaction, input);
      if (!assessment.allowed) {
        return {
          kind: "rejected" as const,
          response: paperRiskRejectionResponse(assessment.rejection),
        };
      }
      // Owner authentication is enforced by src/proxy.ts; LIVE stays fail-closed.
      const cfg = assessment.config;
      const mode = "PAPER" as const;
      const paperNumbers = assessment.numbers;

      const { strategyType, strategyLabel, path, coin } = paperNumbers;
      const capitalIrt = paperNumbers.capitalIrt;
      const { grossProfitIrt, totalFeeIrt, slippageIrt, netProfitIrt } = paperNumbers;
      const netProfitPct = Number(
        ((netProfitIrt / Math.max(1, capitalIrt)) * 100).toFixed(2),
      );
      const legs = paperNumbers.legs;
      const status = "SIMULATED" as const;
      const jitter = Math.floor(Math.random() * 25) - 12;
      const executionMs = Math.max(145, paperNumbers.estimatedExecutionMs + jitter);
      const exchangeOrderIds: string[] = [];

      // PAPER entries never alter the read-only exchange balance snapshot.
      const [inserted] = await transaction
        .insert(arbixExecutions)
        .values({
          mode,
          strategyType,
          strategyLabel,
          path,
          coin,
          capitalIrt,
          grossProfitIrt,
          totalFeeIrt,
          slippageIrt,
          netProfitIrt,
          netProfitPct,
          executionMs,
          status,
          legsJson: JSON.stringify(legs),
          exchangeOrderIdsJson: JSON.stringify(exchangeOrderIds),
          telegramSent: Boolean(cfg.telegramAutoSend),
          telegramStatus: "SIMULATED",
        })
        .returning();

      let newCompoundedCapitalIrt: number | undefined;
      if (cfg.autoCompoundProfits && netProfitIrt > 0) {
        newCompoundedCapitalIrt = Math.min(
          cfg.maxOrderCapitalIrt,
          Math.round(cfg.defaultCapitalIrt + netProfitIrt),
        );
        await transaction
          .update(arbixConfig)
          .set({ defaultCapitalIrt: newCompoundedCapitalIrt, updatedAt: new Date() })
          .where(eq(arbixConfig.id, cfg.id));
      }

      const reportText = buildArbixTelegramReport({
        mode,
        strategyLabel,
        path,
        capitalIrt,
        netProfitIrt,
        netProfitPct,
        totalFeeIrt,
        slippageIrt,
        executionMs,
        status,
      });

      return {
        kind: "executed" as const,
        cfg,
        mode,
        inserted,
        reportText,
        exchangeOrderIds,
        newCompoundedCapitalIrt,
      };
    });

    if (outcome.kind === "rejected") return outcome.response;
    const { cfg, mode, inserted, reportText, exchangeOrderIds, newCompoundedCapitalIrt } = outcome;

    let telegramDelivery: "SENT" | "SIMULATED" | "FAILED" = "SIMULATED";
    if (cfg?.telegramAutoSend !== false) {
      const tgRes = await dispatchTelegramMessage({
        text: reportText,
        executionId: inserted.id,
        botToken: cfg?.telegramBotToken,
        chatId: cfg?.telegramChatId,
      });
      telegramDelivery = tgRes.deliveryStatus;

      await database
        .update(arbixExecutions)
        .set({
          telegramSent: true,
          telegramStatus: tgRes.deliveryStatus,
        })
        .where(eq(arbixExecutions.id, inserted.id));
    }

    return executeJson({
      ok: true,
      execution: { ...inserted, telegramStatus: telegramDelivery },
      reportText,
      telegramDelivery,
      exchangeOrderIds,
      newCompoundedCapitalIrt,
    });
  } catch (error) {
    console.error("POST /api/execute error:", safeErrorCategory(error));
    return executeJson(
      { ok: false, error: "خطا در اجرای سفارش آربیتراژ" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  return executePost(request);
}
