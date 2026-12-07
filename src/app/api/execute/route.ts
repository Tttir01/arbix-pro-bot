import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  arbixConfig,
  arbixExecutions,
  exchangeBalances,
  liveOrderQueue,
} from "@/db/schema";
import { and, eq, gte, sql } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import {
  buildArbixTelegramReport,
  formatInt,
  MIN_EXCHANGE_CAPITAL_IRT,
} from "@/lib/format";
import { dispatchTelegramMessage } from "@/lib/telegram";
import { resolveEffectiveCredentials } from "@/lib/vault";
import {
  executeMultiLegLiveOrders,
  LiveLegInput,
} from "@/lib/exchange-clients";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    await ensureArbixSeeded();
    const body = await request.json();

    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const mode = cfg?.tradingMode === "LIVE" ? "LIVE" : "PAPER";

    // Fail closed: this public API route has no authenticated owner session.
    // Never allow it to submit real exchange orders until request authentication,
    // order idempotency, and fill/recovery controls are implemented and verified.
    if (mode === "LIVE") {
      return NextResponse.json(
        {
          ok: false,
          code: "LIVE_EXECUTION_LOCKED",
          error:
            "معامله واقعی از این مسیر قفل است؛ مسیر فعلی احراز هویت مالک و بازیابی امن سفارش ناقص را تضمین نمی‌کند. حالت PAPER را انتخاب کنید.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    if (cfg?.killSwitchActive) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "کلید توقف اضطراری (Kill-Switch) فعال است! برای ثبت سفارش جدید ابتدا قفل ایمنی را از نوار بالا باز کنید.",
        },
        { status: 403 }
      );
    }

    const requestedCap = Math.max(
      MIN_EXCHANGE_CAPITAL_IRT,
      Math.round(Number(body.capitalIrt) || cfg?.defaultCapitalIrt || 100_000)
    );
    if (cfg?.maxOrderCapitalIrt && requestedCap > cfg.maxOrderCapitalIrt) {
      return NextResponse.json(
        {
          ok: false,
          error: `سرمایه درخواستی (${formatInt(requestedCap)} ت) بیشتر از سقف مجاز هر سفارش (${formatInt(cfg.maxOrderCapitalIrt)} ت) در سپر مدیریت ریسک است.`,
        },
        { status: 400 }
      );
    }

    // Check 24h net loss circuit breaker
    const dayAgo = new Date(Date.now() - 24 * 3600 * 1000);
    const recentTrades = await db
      .select()
      .from(arbixExecutions)
      .where(gte(arbixExecutions.executedAt, dayAgo));
    const pnl24h = recentTrades.reduce((s, r) => s + r.netProfitIrt, 0);
    if (cfg?.dailyMaxLossIrt && pnl24h <= -Math.abs(cfg.dailyMaxLossIrt)) {
      return NextResponse.json(
        {
          ok: false,
          error: `سپر محافظ ضرر روزانه فعال شده است (زیان ۲۴ ساعت اخیر به سقف ${formatInt(cfg.dailyMaxLossIrt)} تومان رسیده است).`,
        },
        { status: 403 }
      );
    }

    // If LIVE mode is active, verify exchange API keys exist
    const creds = resolveEffectiveCredentials(cfg);
    if (mode === "LIVE") {
      const hasWlx = Boolean(creds.wallexApiKey);
      const hasNbx = Boolean(creds.nobitexApiToken);
      const strategyType = String(body.strategyType || "");

      if (
        (strategyType === "triangular_wallex" && !hasWlx) ||
        (strategyType === "triangular_nobitex" && !hasNbx) ||
        (strategyType === "twoway" && (!hasWlx || !hasNbx))
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              "برای اجرای معامله در حالت واقعی (LIVE)، ابتدا کلید API والکس و نوبیتکس را در تب تنظیمات ثبت کنید یا حالت را روی کاغذی (PAPER) قرار دهید.",
          },
          { status: 400 }
        );
      }
    }

    const strategyType = String(body.strategyType || "triangular_wallex");
    const strategyLabel = String(body.strategyLabel || "مثلثی (والکس)");
    const path = String(body.path || "IRT → LTC → USDT → IRT");
    const coin = String(body.coin || "LTC");
    const exchangePrimary =
      body.exchangePrimary === "nobitex" ? "nobitex" : "wallex";
    const exchangeSecondary =
      body.exchangeSecondary === "wallex" ? "wallex" : "nobitex";

    const capitalIrt = requestedCap;
    const grossProfitIrt = Math.round(Number(body.grossProfitIrt) || 0);
    const totalFeeIrt = Math.round(Number(body.totalFeeIrt) || 0);
    const slippageIrt = Math.round(Number(body.slippageIrt) || 0);
    const netProfitIrt = Math.round(
      body.netProfitIrt !== undefined
        ? Number(body.netProfitIrt)
        : grossProfitIrt - totalFeeIrt - slippageIrt
    );
    const netProfitPct = Number(
      ((netProfitIrt / Math.max(1, capitalIrt)) * 100).toFixed(2)
    );

    const legs: LiveLegInput[] = Array.isArray(body.legs) ? body.legs : [];
    const status = String(body.status || "FILLED");

    let executionMs: number;
    let exchangeOrderIds: string[] = [];

    if (mode === "LIVE") {
      // Check if user's Iran Local Bridge is actively connected (heartbeat < 12s ago)
      const bridgeOnline =
        cfg?.lastBridgeHeartbeatAt &&
        Date.now() - new Date(cfg.lastBridgeHeartbeatAt).getTime() <= 12_000;

      if (bridgeOnline) {
        // Queue order for execution by the Iran Local Bridge (from user's Iranian IP)
        const [queued] = await db
          .insert(liveOrderQueue)
          .values({
            strategyType,
            strategyLabel,
            path,
            coin,
            capitalIrt,
            expectedNetProfitIrt: netProfitIrt,
            legsJson: JSON.stringify(legs),
            status: "PENDING_BRIDGE",
          })
          .returning();

        // Poll up to 4.5s for instant bridge fill
        const pollDeadline = Date.now() + 4500;
        while (Date.now() < pollDeadline) {
          await new Promise((r) => setTimeout(r, 450));
          const [check] = await db
            .select()
            .from(liveOrderQueue)
            .where(eq(liveOrderQueue.id, queued.id));

          if (check?.status === "FILLED_ON_EXCHANGE") {
            return NextResponse.json({
              ok: true,
              queuedViaBridge: true,
              exchangeOrderIds: JSON.parse(check.exchangeOrderIdsJson || "[]"),
              reportText: `✅ سفارش واقعی از طریق «پل اجرایی ایران» در صرافی ثبت شد.`,
            });
          }
          if (check?.status === "FAILED_ON_EXCHANGE") {
            return NextResponse.json(
              {
                ok: false,
                error: `رد سفارش توسط صرافی: ${
                  check.errorMessage || "موجودی یا حداقل سفارش صرافی کافی نیست."
                }`,
              },
              { status: 400 }
            );
          }
        }

        return NextResponse.json({
          ok: true,
          queuedViaBridge: true,
          reportText: `⏳ سفارش واقعی به «پل اجرایی ایران» ارسال شد و پس از تایید صرافی به تلگرام گزارش می‌شود.`,
        });
      }

      // Otherwise try direct exchange execution (works if deployed in Iran or Iran Proxy Gateway is set)
      const liveExec = await executeMultiLegLiveOrders({
        strategyType,
        capitalIrt,
        legs,
        wallexApiKey: creds.wallexApiKey,
        nobitexApiToken: creds.nobitexApiToken,
        wallexBaseUrl: cfg?.wallexBaseUrl,
        nobitexBaseUrl: cfg?.nobitexBaseUrl,
      });

      if (!liveExec.ok) {
        // Auto-pause Auto-Bot if Geo-IP blocked so it never spams or fakes trades
        if (cfg?.autoExecuteEnabled && liveExec.errorCode === "GEO_IP_TIMEOUT") {
          await db
            .update(arbixConfig)
            .set({ autoExecuteEnabled: false, updatedAt: new Date() })
            .where(eq(arbixConfig.id, cfg.id));
        }

        return NextResponse.json(
          {
            ok: false,
            errorCode: liveExec.errorCode,
            error:
              liveExec.errorMessageFa ||
              "ارسال سفارش واقعی به صرافی ناموفق بود؛ هیچ معامله ساختگی ثبت نشد.",
          },
          { status: 502 }
        );
      }

      executionMs = liveExec.totalLatencyMs;
      exchangeOrderIds = liveExec.receipts.map((r) => r.orderId);
    } else {
      // PAPER MODE: Transparent paper trading simulation
      const baseMs = Number(body.estimatedExecutionMs) || 305;
      const jitter = Math.floor(Math.random() * 25) - 12;
      executionMs = Math.max(145, Math.round(baseMs + jitter));
      exchangeOrderIds = legs.map(
        (l) =>
          `PAPER-${l.exchange.toUpperCase()}-${Math.floor(
            10000 + Math.random() * 90000
          )}`
      );
    }

    // Update Exchange Balances in PostgreSQL
    if (strategyType === "twoway") {
      // Buy coin on primary exchange (IRT decreases, Coin increases), Sell same coin on secondary exchange (Coin decreases, IRT increases by capital + netProfit)
      const buyPrice = Number(legs[0]?.price) || 89_500;
      const coinQty = capitalIrt / Math.max(1, buyPrice);

      await db
        .update(exchangeBalances)
        .set({
          freeAmount: sql`GREATEST(0, ${exchangeBalances.freeAmount} - ${capitalIrt})`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(exchangeBalances.exchange, exchangePrimary),
            eq(exchangeBalances.asset, "IRT")
          )
        );

      await db
        .update(exchangeBalances)
        .set({
          freeAmount: sql`${exchangeBalances.freeAmount} + ${coinQty}`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(exchangeBalances.exchange, exchangePrimary),
            eq(exchangeBalances.asset, coin)
          )
        );

      await db
        .update(exchangeBalances)
        .set({
          freeAmount: sql`GREATEST(0, ${exchangeBalances.freeAmount} - ${coinQty})`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(exchangeBalances.exchange, exchangeSecondary),
            eq(exchangeBalances.asset, coin)
          )
        );

      await db
        .update(exchangeBalances)
        .set({
          freeAmount: sql`GREATEST(0, ${exchangeBalances.freeAmount} + ${capitalIrt + netProfitIrt})`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(exchangeBalances.exchange, exchangeSecondary),
            eq(exchangeBalances.asset, "IRT")
          )
        );
    } else {
      // Triangular loop starts in IRT and settles back into IRT on the same exchange!
      await db
        .update(exchangeBalances)
        .set({
          freeAmount: sql`GREATEST(0, ${exchangeBalances.freeAmount} + ${netProfitIrt})`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(exchangeBalances.exchange, exchangePrimary),
            eq(exchangeBalances.asset, "IRT")
          )
        );
    }

    // Insert execution record
    const [inserted] = await db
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
        telegramSent: Boolean(cfg?.telegramAutoSend),
        telegramStatus: "SIMULATED",
      })
      .returning();

    // Auto-Compound realized net profit into base capital if enabled
    let newCompoundedCapitalIrt: number | undefined;
    if (cfg?.autoCompoundProfits && netProfitIrt > 0) {
      newCompoundedCapitalIrt = Math.min(
        cfg.maxOrderCapitalIrt,
        Math.round(cfg.defaultCapitalIrt + netProfitIrt)
      );
      await db
        .update(arbixConfig)
        .set({
          defaultCapitalIrt: newCompoundedCapitalIrt,
          updatedAt: new Date(),
        })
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

    let telegramDelivery: "SENT" | "SIMULATED" | "FAILED" = "SIMULATED";
    if (cfg?.telegramAutoSend !== false) {
      const tgRes = await dispatchTelegramMessage({
        text: reportText,
        executionId: inserted.id,
        botToken: cfg?.telegramBotToken,
        chatId: cfg?.telegramChatId,
      });
      telegramDelivery = tgRes.deliveryStatus;

      await db
        .update(arbixExecutions)
        .set({
          telegramSent: true,
          telegramStatus: tgRes.deliveryStatus,
        })
        .where(eq(arbixExecutions.id, inserted.id));
    }

    return NextResponse.json({
      ok: true,
      execution: { ...inserted, telegramStatus: telegramDelivery },
      reportText,
      telegramDelivery,
      exchangeOrderIds,
      newCompoundedCapitalIrt,
    });
  } catch (error) {
    console.error("POST /api/execute error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در اجرای سفارش آربیتراژ" },
      { status: 500 }
    );
  }
}
