import { safeErrorCategory } from "@/lib/safe-error";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  arbixConfig,
  exchangeBalances,
  rebalanceTransfers,
} from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { buildArbixRebalanceReport } from "@/lib/format";
import { dispatchTelegramMessage } from "@/lib/telegram";
import { parseRebalanceBody } from "./body";
import {
  normalizeRebalanceSimulationInput,
  parseRebalanceTransferId,
} from "@/lib/rebalance-validation";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const parsedBody = await parseRebalanceBody(request);
  if ("response" in parsedBody) return parsedBody.response;
  const normalizedInput = normalizeRebalanceSimulationInput(parsedBody.body);
  if (!normalizedInput.ok) {
    return NextResponse.json(
      {
        ok: false,
        code: "INVALID_REBALANCE_INPUT",
        error: `مقدار فیلد ${normalizedInput.field} معتبر نیست.`,
      },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const {
    fromExchange,
    asset,
    amount,
    network,
    networkFeeAsset,
    networkFeeIrt,
    estimatedMinutes,
    instantSettle,
  } = normalizedInput.value;
  const toExchange = fromExchange === "wallex" ? "nobitex" : "wallex";

  try {
    await ensureArbixSeeded();

    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const mode = cfg?.tradingMode === "LIVE" ? "LIVE" : "PAPER";
    if (mode === "LIVE") {
      return NextResponse.json(
        { ok: false, code: "LIVE_EXECUTION_LOCKED", error: "توازن دارایی در این نسخه فقط شبیه‌سازی PAPER است؛ هیچ انتقال واقعی انجام نشد." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const [sourceBal] = await db
      .select()
      .from(exchangeBalances)
      .where(
        and(
          eq(exchangeBalances.exchange, fromExchange),
          eq(exchangeBalances.asset, asset)
        )
      );

    if (!sourceBal || sourceBal.freeAmount < amount) {
      return NextResponse.json(
        {
          ok: false,
          error: `موجودی آزاد ${asset} در ${
            fromExchange === "wallex" ? "والکس" : "نوبیتکس"
          } کافی نیست.`,
        },
        { status: 400 }
      );
    }

    const txRef = `PAPER-SIM-${network.split(/\s+/)[0].toUpperCase()}-${Math.floor(
      100000 + Math.random() * 900000
    )}`;
    const status = instantSettle ? "SIMULATED" : "SIMULATED_PENDING";

    // This records a PAPER-only transfer scenario. Do not alter the real,
    // read-only exchange balance snapshot.
    const [inserted] = await db
      .insert(rebalanceTransfers)
      .values({
        mode,
        fromExchange,
        toExchange,
        asset,
        network,
        amount,
        networkFeeAsset,
        networkFeeIrt,
        estimatedMinutes,
        status,
        txRef,
      })
      .returning();

    const reportText = buildArbixRebalanceReport({
      mode,
      fromExchangeFa: fromExchange === "wallex" ? "والکس" : "نوبیتکس",
      toExchangeFa: toExchange === "wallex" ? "والکس" : "نوبیتکس",
      asset,
      amount,
      network,
      networkFeeAsset,
      networkFeeIrt,
      status,
      txRef,
    });

    if (cfg?.telegramAutoSend !== false) {
      await dispatchTelegramMessage({
        text: reportText,
        botToken: cfg?.telegramBotToken,
        chatId: cfg?.telegramChatId,
      });
    }

    return NextResponse.json({
      ok: true,
      transfer: inserted,
      reportText,
    });
  } catch (error) {
    console.error("POST /api/rebalance error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در ثبت انتقال توازن موجودی" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  const parsedBody = await parseRebalanceBody(request);
  if ("response" in parsedBody) return parsedBody.response;
  const body = parsedBody.body;
  const id = parseRebalanceTransferId(body.id);
  if (id === null) {
    return NextResponse.json(
      { ok: false, code: "INVALID_REBALANCE_ID", error: "شناسهٔ انتقال معتبر نیست." },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  try {
    await ensureArbixSeeded();
    const [cfg] = await db.select().from(arbixConfig).limit(1);
    if (cfg?.tradingMode === "LIVE") {
      return NextResponse.json(
        { ok: false, code: "LIVE_EXECUTION_LOCKED", error: "تکمیل انتقال در حالت LIVE از این نسخه ممکن نیست." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const [tr] = await db
      .select()
      .from(rebalanceTransfers)
      .where(eq(rebalanceTransfers.id, id));

    if (!tr) {
      return NextResponse.json({ ok: false, error: "رکورد شبیه‌سازی پیدا نشد." }, { status: 404 });
    }
    if (tr.mode !== "PAPER") {
      return NextResponse.json(
        { ok: false, code: "LIVE_EXECUTION_LOCKED", error: "رکوردهای قدیمی با حالت LIVE قابل تکمیل نیستند." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (tr.status !== "SIMULATED_PENDING" && tr.status !== "IN_TRANSIT") {
      return NextResponse.json({ ok: true, transfer: tr });
    }

    // Completing a simulated transfer only advances its PAPER record; it must
    // not credit or unlock the read-only exchange balance snapshot.
    const [updated] = await db
      .update(rebalanceTransfers)
      .set({ status: "SIMULATED" })
      .where(eq(rebalanceTransfers.id, id))
      .returning();

    return NextResponse.json({ ok: true, transfer: updated });
  } catch (error) {
    console.error("PATCH /api/rebalance error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در تأیید نهایی انتقال" },
      { status: 500 }
    );
  }
}
