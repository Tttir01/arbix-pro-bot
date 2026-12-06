import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import {
  arbixConfig,
  arbixExecutions,
  exchangeBalances,
  liveOrderQueue,
} from "@/db/schema";
import { and, asc, eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { resolveEffectiveCredentials } from "@/lib/vault";
import { buildArbixTelegramReport } from "@/lib/format";
import { dispatchTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    await ensureArbixSeeded();
    const tokenHeader = (
      request.headers.get("x-arbix-bridge-token") ?? ""
    ).trim();

    const [cfg] = await db.select().from(arbixConfig).limit(1);
    if (!cfg || !cfg.bridgeAuthToken || tokenHeader !== cfg.bridgeAuthToken) {
      return NextResponse.json(
        { ok: false, error: "Invalid bridge token" },
        { status: 401 }
      );
    }

    const body = await request.json();
    const action = String(body.action || "heartbeat");
    const creds = resolveEffectiveCredentials(cfg);

    if (action === "heartbeat") {
      // 1. Update heartbeat timestamp + optional real Iranian exchange quotes
      const patch: Partial<typeof arbixConfig.$inferInsert> = {
        lastBridgeHeartbeatAt: new Date(),
      };
      if (body.quotes && typeof body.quotes === "object") {
        patch.bridgeLiveQuotesJson = JSON.stringify(body.quotes);
      }
      await db
        .update(arbixConfig)
        .set(patch)
        .where(eq(arbixConfig.id, cfg.id));

      // 2. Sync real wallet balances pushed by the Iran Bridge
      if (Array.isArray(body.balances)) {
        for (const item of body.balances as Array<{
          exchange?: string;
          asset?: string;
          free?: number;
          locked?: number;
        }>) {
          const ex = item.exchange === "nobitex" ? "nobitex" : "wallex";
          const asset = String(item.asset || "").toUpperCase();
          const free = Number(item.free ?? 0);
          const locked = Number(item.locked ?? 0);
          if (asset && Number.isFinite(free)) {
            await db
              .update(exchangeBalances)
              .set({
                freeAmount: free,
                lockedAmount: Number.isFinite(locked) ? locked : 0,
                updatedAt: new Date(),
              })
              .where(
                and(
                  eq(exchangeBalances.exchange, ex),
                  eq(exchangeBalances.asset, asset)
                )
              );
          }
        }
      }

      // 3. Fetch next pending LIVE order for the Iran Bridge to execute
      const pendingOrders = await db
        .select()
        .from(liveOrderQueue)
        .where(eq(liveOrderQueue.status, "PENDING_BRIDGE"))
        .orderBy(asc(liveOrderQueue.id))
        .limit(3);

      return NextResponse.json({
        ok: true,
        credentials: {
          wallexApiKey: creds.wallexApiKey,
          nobitexApiToken: creds.nobitexApiToken,
        },
        pendingOrders,
      });
    }

    if (action === "order_result") {
      const queueId = Number(body.queueId);
      const [queued] = await db
        .select()
        .from(liveOrderQueue)
        .where(eq(liveOrderQueue.id, queueId));

      if (!queued || queued.status !== "PENDING_BRIDGE") {
        return NextResponse.json({ ok: true });
      }

      const success = Boolean(body.success);
      const orderIds: string[] = Array.isArray(body.orderIds)
        ? body.orderIds.map(String)
        : [];
      const executionMs = Math.max(45, Number(body.executionMs) || 240);
      const errorMessage = body.errorMessage ? String(body.errorMessage) : null;

      await db
        .update(liveOrderQueue)
        .set({
          status: success ? "FILLED_ON_EXCHANGE" : "FAILED_ON_EXCHANGE",
          exchangeOrderIdsJson: JSON.stringify(orderIds),
          errorMessage,
          completedAt: new Date(),
        })
        .where(eq(liveOrderQueue.id, queueId));

      const statusLabel = success ? "FILLED" : "REJECTED";
      const realizedNetIrt = success
        ? Math.round(Number(body.realizedNetProfitIrt ?? queued.expectedNetProfitIrt))
        : 0;
      const realizedPct = Number(
        ((realizedNetIrt / Math.max(1, queued.capitalIrt)) * 100).toFixed(2)
      );
      const feeIrt = Math.round(queued.capitalIrt * 0.0042);
      const slipIrt = Math.round(queued.capitalIrt * 0.0002);

      const [inserted] = await db
        .insert(arbixExecutions)
        .values({
          mode: "LIVE",
          strategyType: queued.strategyType,
          strategyLabel: queued.strategyLabel,
          path: queued.path,
          coin: queued.coin,
          capitalIrt: queued.capitalIrt,
          grossProfitIrt: realizedNetIrt + feeIrt + slipIrt,
          totalFeeIrt: success ? feeIrt : 0,
          slippageIrt: success ? slipIrt : 0,
          netProfitIrt: realizedNetIrt,
          netProfitPct: realizedPct,
          executionMs,
          status: statusLabel,
          legsJson: queued.legsJson,
          exchangeOrderIdsJson: JSON.stringify(orderIds),
          telegramSent: Boolean(cfg.telegramAutoSend),
          telegramStatus: "SIMULATED",
        })
        .returning();

      const reportText = success
        ? buildArbixTelegramReport({
            mode: "LIVE",
            strategyLabel: queued.strategyLabel,
            path: queued.path,
            capitalIrt: queued.capitalIrt,
            netProfitIrt: realizedNetIrt,
            netProfitPct: realizedPct,
            totalFeeIrt: feeIrt,
            slippageIrt: slipIrt,
            executionMs,
            status: "FILLED",
          }) + `\nشناسه صرافی: ${orderIds.join(" | ")}`
        : [
            `❌ سفارش واقعی توسط صرافی رد شد — Arbix Pro`,
            `استراتژی: ${queued.strategyLabel}`,
            `مسیر: ${queued.path}`,
            `سرمایه درخواستی: ${Math.round(queued.capitalIrt).toLocaleString("en-US")} تومان`,
            `علت دقیق صرافی: ${errorMessage || "خطای موجودی یا حداقل حجم سفارش"}`,
          ].join("\n");

      if (cfg.telegramAutoSend) {
        const tg = await dispatchTelegramMessage({
          text: reportText,
          executionId: inserted.id,
          botToken: cfg.telegramBotToken,
          chatId: cfg.telegramChatId,
        });
        await db
          .update(arbixExecutions)
          .set({ telegramStatus: tg.deliveryStatus })
          .where(eq(arbixExecutions.id, inserted.id));
      }

      return NextResponse.json({ ok: true, executionId: inserted.id });
    }

    return NextResponse.json(
      { ok: false, error: "Unsupported bridge action" },
      { status: 400 }
    );
  } catch (error) {
    console.error("POST /api/bridge error:", error);
    return NextResponse.json(
      { ok: false, error: "Bridge server error" },
      { status: 500 }
    );
  }
}
