import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
import { loadArbixWorkspace } from "@/lib/workspace-data";
import {
  formatInt,
  formatSignedInt,
  formatSignedPct,
  MIN_EXCHANGE_CAPITAL_IRT,
} from "@/lib/format";
import { pollAuthorizedTelegramUpdates } from "@/lib/telegram-commands";
import { dispatchTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const proto = request.headers.get("x-forwarded-proto") || "https";
    const host =
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      "";
    const publicUrl =
      host && !host.includes("127.0.0.1") && !host.includes("localhost")
        ? `${proto}://${host}`
        : undefined;

    // 1. Poll incoming commands / button clicks from authorized Telegram Chat ID
    await pollAuthorizedTelegramUpdates(publicUrl);

    const { searchParams } = new URL(request.url);
    const capParam = Number(searchParams.get("capitalIrt") ?? "0");
    const overrideCap =
      Number.isFinite(capParam) && capParam >= MIN_EXCHANGE_CAPITAL_IRT
        ? Math.round(capParam)
        : undefined;

    const data = await loadArbixWorkspace(overrideCap);

    // 2. Spread Anomaly Spike Radar:
    // If Auto-Bot is OFF (manual oversight) and a high-profit spike exceeds spikeAlertThresholdPct,
    // send a throttled (max once per 5 min) actionable alert with Inline Execute button to Telegram!
    if (
      !data.config.autoExecuteEnabled &&
      !data.config.killSwitchActive &&
      data.config.telegramAutoSend &&
      data.config.hasTelegramCredentials
    ) {
      const topSpike = [
        ...data.snapshot.triangularOpportunities,
        ...data.snapshot.twoWayOpportunities,
      ].sort((a, b) => b.netProfitPct - a.netProfitPct)[0];

      if (
        topSpike &&
        topSpike.netProfitPct >= data.config.spikeAlertThresholdPct &&
        topSpike.netProfitIrt > 0
      ) {
        const [rawCfg] = await db.select().from(arbixConfig).limit(1);
        const lastAlertMs = rawCfg?.lastSpikeAlertAt
          ? new Date(rawCfg.lastSpikeAlertAt).getTime()
          : 0;

        if (rawCfg && Date.now() - lastAlertMs >= 5 * 60 * 1000) {
          await db
            .update(arbixConfig)
            .set({ lastSpikeAlertAt: new Date() })
            .where(eq(arbixConfig.id, rawCfg.id));

          const spikeMsg = [
            `🚨 رادار جهش اسپرد — Arbix Pro`,
            `استراتژی: ${topSpike.strategyLabel}`,
            `مسیر: ${topSpike.path}`,
            `سرمایه مبنا: ${formatInt(topSpike.capitalIrt)} تومان`,
            `سود خالص تخمینی: ${formatSignedInt(
              topSpike.netProfitIrt
            )} تومان (${formatSignedPct(topSpike.netProfitPct)})`,
            `برای اجرای فوری روی دکمه شیشه‌ای زیر بزنید:`,
          ].join("\n");

          await dispatchTelegramMessage({
            text: spikeMsg,
            botToken: rawCfg.telegramBotToken,
            chatId: rawCfg.telegramChatId,
            inlineKeyboard: [
              [
                {
                  text: `⚡️ اجرای فوری ${topSpike.coin} (${formatSignedPct(
                    topSpike.netProfitPct
                  )})`,
                  callback_data: "/exec",
                },
                { text: "🎛 منوی کامل", callback_data: "/menu" },
              ],
            ],
          });
        }
      }
    }

    return NextResponse.json({ ok: true, ...data });
  } catch (error) {
    console.error("GET /api/scanner error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در دریافت داده‌های اسکنر Arbix Pro" },
      { status: 500 }
    );
  }
}
