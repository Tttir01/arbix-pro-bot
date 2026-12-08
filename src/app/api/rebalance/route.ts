import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  arbixConfig,
  exchangeBalances,
  rebalanceTransfers,
} from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { buildArbixRebalanceReport } from "@/lib/format";
import { dispatchTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    await ensureArbixSeeded();
    const body = await request.json();

    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const mode = cfg?.tradingMode === "LIVE" ? "LIVE" : "PAPER";
    if (mode === "LIVE") {
      return NextResponse.json(
        { ok: false, code: "LIVE_EXECUTION_LOCKED", error: "توازن دارایی در این نسخه فقط شبیه‌سازی PAPER است؛ هیچ انتقال واقعی انجام نشد." },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    const fromExchange =
      body.fromExchange === "nobitex" ? "nobitex" : "wallex";
    const toExchange = fromExchange === "wallex" ? "nobitex" : "wallex";
    const asset = String(body.asset || "USDT").toUpperCase();
    const amount = Number(body.amount) || 0;
    const network = String(body.network || "TRC20");
    const networkFeeAsset = Math.max(0, Number(body.networkFeeAsset) || 0);
    const networkFeeIrt = Math.max(0, Math.round(Number(body.networkFeeIrt) || 0));
    const estimatedMinutes = Math.max(1, Math.round(Number(body.estimatedMinutes) || 2));
    const instantSettle = body.instantSettle !== false;

    if (amount <= 0) {
      return NextResponse.json(
        { ok: false, error: "مقدار انتقال باید بزرگ‌تر از صفر باشد." },
        { status: 400 }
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

    const netReceived = Math.max(0, amount - networkFeeAsset);
    const txRef = `PAPER-SIM-${network.split(/\s+/)[0].toUpperCase()}-${Math.floor(
      100000 + Math.random() * 900000
    )}`;
    const status = instantSettle ? "SIMULATED" : "SIMULATED_PENDING";

    // Update only the local PAPER ledger. No blockchain or exchange transfer is sent.
    await db
      .update(exchangeBalances)
      .set({
        freeAmount: sql`GREATEST(0, ${exchangeBalances.freeAmount} - ${amount})`,
        updatedAt: new Date(),
      })
      .where(eq(exchangeBalances.id, sourceBal.id));

    // In PAPER, model either immediate credit or a pending local ledger entry.
    if (instantSettle) {
      await db
        .update(exchangeBalances)
        .set({
          freeAmount: sql`${exchangeBalances.freeAmount} + ${netReceived}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(exchangeBalances.exchange, toExchange),
            eq(exchangeBalances.asset, asset)
          )
        );
    } else {
      await db
        .update(exchangeBalances)
        .set({
          lockedAmount: sql`${exchangeBalances.lockedAmount} + ${netReceived}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(exchangeBalances.exchange, toExchange),
            eq(exchangeBalances.asset, asset)
          )
        );
    }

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
    console.error("POST /api/rebalance error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در ثبت انتقال توازن موجودی" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    await ensureArbixSeeded();
    const body = await request.json();
    const id = Number(body.id);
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

    const netReceived = Math.max(0, tr.amount - tr.networkFeeAsset);

    await db
      .update(exchangeBalances)
      .set({
        lockedAmount: sql`GREATEST(0, ${exchangeBalances.lockedAmount} - ${netReceived})`,
        freeAmount: sql`${exchangeBalances.freeAmount} + ${netReceived}`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(exchangeBalances.exchange, tr.toExchange),
          eq(exchangeBalances.asset, tr.asset)
        )
      );

    const [updated] = await db
      .update(rebalanceTransfers)
      .set({ status: "SIMULATED" })
      .where(eq(rebalanceTransfers.id, id))
      .returning();

    return NextResponse.json({ ok: true, transfer: updated });
  } catch (error) {
    console.error("PATCH /api/rebalance error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در تأیید نهایی انتقال" },
      { status: 500 }
    );
  }
}
