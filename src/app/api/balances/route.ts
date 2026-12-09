import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { exchangeBalances } from "@/db/schema";
import { and, eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    await ensureArbixSeeded();
    const body = await request.json();
    const action = String(body.action || "");

    // exchangeBalances now holds the latest read-only exchange snapshot.
    // Never let PAPER wallet controls overwrite real exchange data.
    return NextResponse.json(
      { ok: false, error: "موجودی صرافی‌ها فقط از مسیر همگام‌سازی read-only به‌روزرسانی می‌شود." },
      { status: 403 }
    );

    if (action === "rebalance_50_50") {
      const all = await db.select().from(exchangeBalances);
      const byAsset: Record<string, number> = {};
      for (const row of all) {
        byAsset[row.asset] = (byAsset[row.asset] ?? 0) + row.freeAmount;
      }

      for (const [asset, total] of Object.entries(byAsset)) {
        const half =
          asset === "IRT"
            ? Math.round(total / 2)
            : Number((total / 2).toFixed(6));

        await db
          .update(exchangeBalances)
          .set({ freeAmount: half, updatedAt: new Date() })
          .where(
            and(
              eq(exchangeBalances.exchange, "wallex"),
              eq(exchangeBalances.asset, asset)
            )
          );

        await db
          .update(exchangeBalances)
          .set({ freeAmount: half, updatedAt: new Date() })
          .where(
            and(
              eq(exchangeBalances.exchange, "nobitex"),
              eq(exchangeBalances.asset, asset)
            )
          );
      }

      return NextResponse.json({
        ok: true,
        message: "موجودی‌ها فقط در دفتر محلی PAPER به نسبت ۵۰/۵۰ بازچینی شدند؛ هیچ انتقال یا تغییری در حساب صرافی انجام نشد.",
      });
    }

    if (action === "topup_paper") {
      const all = await db.select().from(exchangeBalances);
      for (const row of all) {
        if (row.asset === "IRT") {
          await db
            .update(exchangeBalances)
            .set({
              freeAmount: row.freeAmount + 50_000_000,
              updatedAt: new Date(),
            })
            .where(eq(exchangeBalances.id, row.id));
        }
      }
      return NextResponse.json({
        ok: true,
        message: "۵۰,۰۰۰,۰۰۰ تومان موجودی کاغذی به هر یک از صرافی‌های والکس و نوبیتکس اضافه شد.",
      });
    }

    if (action === "update_single") {
      const id = Number(body.id);
      const freeAmount = Math.max(0, Number(body.freeAmount) || 0);
      if (!Number.isFinite(id) || id <= 0) {
        return NextResponse.json(
          { ok: false, error: "شناسه دارایی معتبر نیست" },
          { status: 400 }
        );
      }
      await db
        .update(exchangeBalances)
        .set({ freeAmount, updatedAt: new Date() })
        .where(eq(exchangeBalances.id, id));

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json(
      { ok: false, error: "عملیات درخواستی نامعتبر است" },
      { status: 400 }
    );
  } catch (error) {
    console.error("POST /api/balances error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در به‌روزرسانی موجودی کیف‌پول‌ها" },
      { status: 500 }
    );
  }
}
