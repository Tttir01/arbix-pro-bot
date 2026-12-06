import { db } from "@/db";
import {
  arbixConfig,
  arbixExecutions,
  exchangeBalances,
  liveOrderQueue,
} from "@/db/schema";
import { and, eq, sql } from "drizzle-orm";
import { loadArbixWorkspace } from "./workspace-data";
import {
  answerTelegramCallbackQuery,
  dispatchTelegramMessage,
  TelegramInlineButton,
} from "./telegram";
import {
  buildArbixDailySummaryReport,
  buildArbixStatusReport,
  buildArbixTelegramReport,
  formatCoinAmount,
  formatInt,
  formatSignedInt,
  formatSignedPct,
  MIN_EXCHANGE_CAPITAL_IRT,
} from "./format";
import { resolveEffectiveCredentials } from "./vault";

export const ARBIX_INLINE_MENU: TelegramInlineButton[][] = [
  [
    { text: "📊 بیلان سود (/pnl)", callback_data: "/pnl" },
    { text: "🛰 وضعیت (/status)", callback_data: "/status" },
  ],
  [
    { text: "🔥 ۳ سیگنال برتر (/top)", callback_data: "/top" },
    { text: "⚡️ اجرای بهترین (/exec)", callback_data: "/exec" },
  ],
  [
    { text: "💰 کمترین سرمایه 50K", callback_data: "/cap min" },
    { text: "💼 کیف‌پول‌ها (/wallets)", callback_data: "/wallets" },
  ],
  [
    { text: "🟡 کاغذی (PAPER)", callback_data: "/paper" },
    { text: "🟢 واقعی (LIVE)", callback_data: "/live" },
  ],
  [
    { text: "🌡 نقشه سود", callback_data: "/heatmap" },
    { text: "⚖️ توازن دارایی", callback_data: "/rebalance" },
    { text: "📈 رشد مرکب", callback_data: "/compound" },
  ],
  [
    { text: "🤖 ربات روشن", callback_data: "/autoon" },
    { text: "⏸ ربات خاموش", callback_data: "/autooff" },
    { text: "🚨 قفل Kill", callback_data: "/kill" },
  ],
  [
    { text: "🔐 وضعیت امنیت", callback_data: "/vault" },
    { text: "🔄 بروزرسانی منو", callback_data: "/menu" },
  ],
];

export async function processArbixBotCommand(
  rawInput: string,
  publicBaseUrl?: string,
  returnOnly = false
): Promise<{
  replyText: string;
  deliveryStatus: "SENT" | "SIMULATED" | "FAILED";
  inlineKeyboard?: TelegramInlineButton[][];
}> {
  const parts = rawInput.trim().split(/\s+/);
  const cmd = (parts[0] ?? "").toLowerCase().split("@")[0];
  const arg1 = (parts[1] ?? "").toLowerCase();

  const [rawCfg] = await db.select().from(arbixConfig).limit(1);
  const workspace = await loadArbixWorkspace();

  let replyText = "";
  let attachMenu = false;
  let customInlineKeyboard: TelegramInlineButton[][] | undefined;

  if (cmd === "/menu" || cmd === "menu" || cmd === "/start") {
    attachMenu = true;
    replyText = [
      `🎛 پنل کنترل شیشه‌ای — Arbix Pro`,
      `حالت فعلی: ${
        workspace.config.tradingMode === "LIVE"
          ? "🟢 معامله واقعی (LIVE)"
          : "🟡 معامله کاغذی (PAPER)"
      }`,
      `سرمایه هر پله: ${formatInt(workspace.config.defaultCapitalIrt)} تومان`,
      `رشد مرکب خودکار سود: ${
        workspace.config.autoCompoundProfits ? "🟢 فعال" : "⚪️ غیرفعال"
      }`,
      `شناسه چت مجاز: 🔒 ${workspace.config.telegramChatIdMasked}`,
      ``,
      `از دکمه‌های شیشه‌ای زیر برای کنترل آنی ربات استفاده کنید:`,
    ].join("\n");
  } else if (cmd === "/status" || cmd === "status") {
    replyText = buildArbixStatusReport({
      mode: workspace.config.tradingMode,
      autoExecute: workspace.config.autoExecuteEnabled,
      killSwitch: workspace.config.killSwitchActive,
      wallexUsdtIrt: workspace.snapshot.wallexUsdtIrt.last,
      nobitexUsdtIrt: workspace.snapshot.nobitexUsdtIrt.last,
      wallexLatencyMs: workspace.snapshot.stats.wallexLatencyMs,
      nobitexLatencyMs: workspace.snapshot.stats.nobitexLatencyMs,
      minNetProfitPct: workspace.config.minNetProfitPct,
      defaultCapitalIrt: workspace.config.defaultCapitalIrt,
    });
  } else if (cmd === "/cap" || cmd === "cap") {
    if (!arg1) {
      replyText = [
        `💰 تنظیم سرمایه هر پله — Arbix Pro`,
        `سرمایه فعلی: ${formatInt(workspace.config.defaultCapitalIrt)} تومان`,
        `کمترین سرمایه مجاز صرافی: ${formatInt(MIN_EXCHANGE_CAPITAL_IRT)} تومان`,
        ``,
        `نمونه دستورات تغییر سرمایه:`,
        `/cap min — تنظیم روی کمترین سرمایه (۵۰,۰۰۰ تومان)`,
        `/cap 100000 — تنظیم روی ۱۰۰,۰۰۰ تومان`,
        `/cap 500000 — تنظیم روی ۵۰۰,۰۰۰ تومان`,
      ].join("\n");
    } else if (rawCfg) {
      const parsedAmount =
        arg1 === "min" || arg1 === "minimum"
          ? MIN_EXCHANGE_CAPITAL_IRT
          : Math.round(Number(arg1.replace(/,/g, "")));

      if (!Number.isFinite(parsedAmount) || parsedAmount < MIN_EXCHANGE_CAPITAL_IRT) {
        replyText = `⚠️ کمترین سرمایه مجاز صرافی ${formatInt(
          MIN_EXCHANGE_CAPITAL_IRT
        )} تومان است.\nبرای کمترین سرمایه بفرستید: /cap min`;
      } else {
        await db
          .update(arbixConfig)
          .set({
            defaultCapitalIrt: parsedAmount,
            syncCoinCapitalsToGlobal: true,
            updatedAt: new Date(),
          })
          .where(eq(arbixConfig.id, rawCfg.id));

        replyText = [
          `✅ سرمایه درگیر به‌روزرسانی شد — Arbix Pro`,
          `مقدار جدید: ${formatInt(parsedAmount)} تومان`,
          `پوشش: همگام‌سازی یکپارچه روی تمام رمزارزها فعال است.`,
        ].join("\n");
      }
    }
  } else if (cmd === "/vault" || cmd === "vault") {
    replyText = [
      `🔐 وضعیت گاوصندوق امنیتی — Arbix Pro`,
      `رمزنگاری پایگاه داده: AES-256-GCM فعال`,
      `قفل محرمانگی تلگرام: ${
        workspace.config.telegramVaultLocked ? "🔒 قفل و محافظت‌شده" : "🔓 باز جهت ویرایش"
      }`,
      `شناسه چت مجاز: ${workspace.config.telegramChatIdMasked || "تنظیم نشده"}`,
      `توکن ربات: ${workspace.config.telegramBotTokenMasked || "تنظیم نشده"}`,
      `کلید والکس: ${workspace.config.wallexApiKeyMasked || "تنظیم نشده"}`,
      `توکن نوبیتکس: ${workspace.config.nobitexApiTokenMasked || "تنظیم نشده"}`,
    ].join("\n");
  } else if (cmd === "/pnl" || cmd === "pnl") {
    const bestStrat =
      [...workspace.summary.strategyBreakdown].sort(
        (a, b) => b.netProfitIrt - a.netProfitIrt
      )[0]?.label ?? "مثلثی (والکس)";

    replyText = buildArbixDailySummaryReport({
      mode: workspace.config.tradingMode,
      totalExecutions: workspace.summary.totalExecutions,
      filledExecutions: workspace.summary.filledExecutions,
      winRatePct: workspace.summary.winRatePct,
      cumulativeNetProfitIrt: workspace.summary.cumulativeNetProfitIrt,
      cumulativeFeesIrt: workspace.summary.cumulativeFeesIrt,
      cumulativeSlippageIrt: workspace.summary.cumulativeSlippageIrt,
      avgExecutionMs: workspace.summary.avgExecutionMs,
      bestStrategyLabel: bestStrat,
    });
  } else if (cmd === "/wallets" || cmd === "wallets") {
    const wIrt =
      workspace.balances.find(
        (b) => b.exchange === "wallex" && b.asset === "IRT"
      )?.freeAmount ?? 0;
    const wUsdt =
      workspace.balances.find(
        (b) => b.exchange === "wallex" && b.asset === "USDT"
      )?.freeAmount ?? 0;
    const wLtc =
      workspace.balances.find(
        (b) => b.exchange === "wallex" && b.asset === "LTC"
      )?.freeAmount ?? 0;

    const nIrt =
      workspace.balances.find(
        (b) => b.exchange === "nobitex" && b.asset === "IRT"
      )?.freeAmount ?? 0;
    const nUsdt =
      workspace.balances.find(
        (b) => b.exchange === "nobitex" && b.asset === "USDT"
      )?.freeAmount ?? 0;
    const nLtc =
      workspace.balances.find(
        (b) => b.exchange === "nobitex" && b.asset === "LTC"
      )?.freeAmount ?? 0;

    replyText = [
      `💼 موجودی کیف‌پول‌ها — Arbix Pro`,
      ``,
      `🔹 والکس (Wallex):`,
      `• تومان: ${formatInt(wIrt)} ت`,
      `• تتر: ${formatCoinAmount(wUsdt)} USDT | لایت‌کوین: ${formatCoinAmount(wLtc)} LTC`,
      `• ارزش کل والکس: ${formatInt(workspace.summary.wallexTotalValueIrt)} تومان`,
      ``,
      `🟣 نوبیتکس (Nobitex):`,
      `• تومان: ${formatInt(nIrt)} ت`,
      `• تتر: ${formatCoinAmount(nUsdt)} USDT | لایت‌کوین: ${formatCoinAmount(nLtc)} LTC`,
      `• ارزش کل نوبیتکس: ${formatInt(workspace.summary.nobitexTotalValueIrt)} تومان`,
    ].join("\n");
  } else if (cmd === "/top" || cmd === "top") {
    const topAll = [
      ...workspace.snapshot.triangularOpportunities,
      ...workspace.snapshot.twoWayOpportunities,
    ]
      .sort((a, b) => b.netProfitIrt - a.netProfitIrt)
      .slice(0, 3);

    replyText = [
      `🔥 ۳ سیگنال برتر لحظه‌ای — Arbix Pro`,
      `سرمایه مبنا: ${formatInt(workspace.config.defaultCapitalIrt)} تومان`,
      ``,
      ...topAll.map(
        (o, idx) =>
          `${idx + 1}) ${o.strategyLabel}\nمسیر: ${o.path}\nسود خالص: ${formatSignedInt(
            o.netProfitIrt
          )} ت (${formatSignedPct(o.netProfitPct)}) | ${o.estimatedExecutionMs}ms`
      ),
    ].join("\n\n");
  } else if (cmd === "/paper" && rawCfg) {
    await db
      .update(arbixConfig)
      .set({ tradingMode: "PAPER", updatedAt: new Date() })
      .where(eq(arbixConfig.id, rawCfg.id));
    replyText = `🟡 فرمان تلگرام اجرا شد:\nحالت سامانه روی «معامله کاغذی (PAPER)» قرار گرفت.`;
  } else if (cmd === "/live" && rawCfg) {
    replyText = [
      "⚠️ تغییر به حالت LIVE فقط پس از تأیید جداگانه انجام می‌شود.",
      "در این حالت فرمان اجرای سفارش می‌تواند به پل اجرایی ارسال شود.",
      "برای تأیید، دکمه زیر را بزنید؛ در غیر این صورت PAPER را نگه دارید.",
    ].join("\n");
    customInlineKeyboard = [
      [
        { text: "✅ تأیید تغییر به LIVE", callback_data: "/live_confirm" },
        { text: "↩️ لغو و ماندن در PAPER", callback_data: "/paper" },
      ],
    ];
  } else if (cmd === "/live_confirm" && rawCfg) {
    await db
      .update(arbixConfig)
      .set({ tradingMode: "LIVE", updatedAt: new Date() })
      .where(eq(arbixConfig.id, rawCfg.id));
    replyText = "🟢 حالت سامانه به LIVE تغییر کرد. اجرای سفارش همچنان فقط با فرمان جداگانه و پس از بررسی وضعیت پل ممکن است.";
  } else if (cmd === "/autoon" && rawCfg) {
    if (rawCfg.killSwitchActive) {
      replyText = `⛔️ سپر توقف اضطراری (Kill-Switch) فعال است! ابتدا دستور /unlock را ارسال کنید.`;
    } else {
      await db
        .update(arbixConfig)
        .set({ autoExecuteEnabled: true, updatedAt: new Date() })
        .where(eq(arbixConfig.id, rawCfg.id));
      replyText = `🤖 فرمان تلگرام اجرا شد:\nربات اجرای خودکار Arbix Pro روشن شد.`;
    }
  } else if (cmd === "/autooff" && rawCfg) {
    await db
      .update(arbixConfig)
      .set({ autoExecuteEnabled: false, updatedAt: new Date() })
      .where(eq(arbixConfig.id, rawCfg.id));
    replyText = `⏸ فرمان تلگرام اجرا شد:\nربات اجرای خودکار متوقف گردید.`;
  } else if (cmd === "/kill" && rawCfg) {
    await db
      .update(arbixConfig)
      .set({
        killSwitchActive: true,
        autoExecuteEnabled: false,
        updatedAt: new Date(),
      })
      .where(eq(arbixConfig.id, rawCfg.id));
    replyText = `🚨 توقف اضطراری (Kill-Switch) از طریق تلگرام فعال شد!\nتمامی سفارشات جدید و ربات خودکار قفل شدند.`;
  } else if (cmd === "/unlock" && rawCfg) {
    await db
      .update(arbixConfig)
      .set({ killSwitchActive: false, updatedAt: new Date() })
      .where(eq(arbixConfig.id, rawCfg.id));
    replyText = `🟢 قفل توقف اضطراری باز شد. سامانه آماده به کار است.`;
  } else if (cmd === "/rebalance" || cmd === "rebalance") {
    const skewed = workspace.skewRecommendations.filter(
      (s) => s.severity !== "balanced" && s.recommendedAmount > 0
    );
    if (skewed.length === 0) {
      replyText = `⚖️ وضعیت توازن موجودی — Arbix Pro\nتمامی دارایی‌های والکس و نوبیتکس در محدوده متعادل (۵۰/۵۰) قرار دارند.`;
    } else {
      replyText = [
        `🔄 پیشنهادهای هوشمند توازن موجودی — Arbix Pro`,
        ...skewed.slice(0, 4).map(
          (s) =>
            `• ${s.asset}: انتقال ${
              s.asset === "IRT"
                ? `${formatInt(s.recommendedAmount)} ت`
                : `${formatCoinAmount(s.recommendedAmount)} ${s.asset}`
            } از ${s.fromExchangeFa} به ${s.toExchangeFa} (${s.network})`
        ),
      ].join("\n");
    }
  } else if (cmd === "/heatmap" || cmd === "heatmap") {
    replyText = [
      `🌡 نقشه حرارتی سود خالص ۳ موتور — Arbix Pro`,
      ...workspace.snapshot.heatmapRows.slice(0, 6).map((r) => {
        const w =
          r.wallexTri.netProfitPct !== null
            ? formatSignedPct(r.wallexTri.netProfitPct)
            : "—";
        const n =
          r.nobitexTri.netProfitPct !== null
            ? formatSignedPct(r.nobitexTri.netProfitPct)
            : "—";
        const t =
          r.twoWay.netProfitPct !== null
            ? formatSignedPct(r.twoWay.netProfitPct)
            : "—";
        return `• ${r.coin}: والکس ${w} | نوبیتکس ${n} | دوطرفه ${t}`;
      }),
    ].join("\n");
  } else if (cmd === "/compound" && rawCfg) {
    const nextComp = !rawCfg.autoCompoundProfits;
    await db
      .update(arbixConfig)
      .set({ autoCompoundProfits: nextComp, updatedAt: new Date() })
      .where(eq(arbixConfig.id, rawCfg.id));
    replyText = nextComp
      ? `📈 رشد مرکب خودکار سود (Auto-Compounding) فعال شد.`
      : `⏸ رشد مرکب خودکار متوقف شد.`;
  } else if ((cmd === "/exec" || cmd === "/exec_confirm") && rawCfg) {
    if (cmd === "/exec") {
      const best = [
        ...workspace.snapshot.triangularOpportunities,
        ...workspace.snapshot.twoWayOpportunities,
      ].sort((a, b) => b.netProfitIrt - a.netProfitIrt)[0];
      if (!best || best.netProfitIrt <= 0) {
        replyText = "⏳ در این لحظه سیگنال سوددهی برای نمایش وجود ندارد.";
      } else {
        replyText = [
          "⚠️ تأیید اجرای سیگنال",
          `رمزارز: ${best.coin}`,
          `مسیر: ${best.path}`,
          `سرمایه: ${formatInt(best.capitalIrt)} تومان`,
          `سود خالص تخمینی: ${formatSignedInt(best.netProfitIrt)} تومان (${formatSignedPct(best.netProfitPct)})`,
          `حالت فعلی: ${workspace.config.tradingMode}`,
          "این برآورد تضمین سود نیست. برای ادامه تأیید کنید.",
        ].join("\n");
        customInlineKeyboard = [[
          { text: "✅ تأیید اجرا", callback_data: "/exec_confirm" },
          { text: "❌ لغو", callback_data: "/menu" },
        ]];
      }
    } else {
    if (rawCfg.killSwitchActive) {
      replyText = `⛔️ سپر توقف اضطراری (Kill-Switch) فعال است! ابتدا دستور /unlock را بزنید.`;
    } else {
      const best = [
        ...workspace.snapshot.triangularOpportunities,
        ...workspace.snapshot.twoWayOpportunities,
      ].sort((a, b) => b.netProfitIrt - a.netProfitIrt)[0];

      if (!best || best.netProfitIrt <= 0) {
        replyText = `⏳ در این لحظه سیگنال با سود خالص مثبت در بازار یافت نشد.`;
      } else if (workspace.config.tradingMode === "LIVE") {
        const bridgeOnline =
          rawCfg.lastBridgeHeartbeatAt &&
          Date.now() - new Date(rawCfg.lastBridgeHeartbeatAt).getTime() <= 12_000;

        if (bridgeOnline) {
          await db.insert(liveOrderQueue).values({
            strategyType: best.strategyType,
            strategyLabel: best.strategyLabel,
            path: best.path,
            coin: best.coin,
            capitalIrt: best.capitalIrt,
            expectedNetProfitIrt: best.netProfitIrt,
            legsJson: JSON.stringify(best.legs),
            status: "PENDING_BRIDGE",
          });
          replyText = `⚡️ سفارش واقعی ${best.coin} به «پل اجرایی ایران» ارسال شد؛ پس از تایید صرافی گزارش FILLED ارسال می‌گردد.`;
        } else {
          replyText = [
            `⚠️ سفارش واقعی ثبت نشد (هیچ معامله ساختگی درج نگردید):`,
            `سرور ابری خارج از ایران به دلیل فایروال جغرافیایی (Geo-IP) نوبیتکس و والکس دسترسی مستقیم به هسته صرافی ندارد.`,
            ``,
            `✅ راه‌حل اجرایی:`,
            `۱) از بالای داشبورد دکمه «پل اجرایی ایران (Iran Bridge)» را بزنید و فایل arbix-iran-bridge.mjs را روی کامپیوتر خود در ایران اجرا کنید تا سفارش واقعی مستقیم در حساب صرافی شما ثبت شود؛`,
            `۲) یا برای تست شبیه‌سازی دستور /paper را بفرستید.`,
          ].join("\n");
        }
      } else {
        const execMs = Math.max(155, best.estimatedExecutionMs - 6);
        await db
          .update(exchangeBalances)
          .set({
            freeAmount: sql`GREATEST(0, ${exchangeBalances.freeAmount} + ${best.netProfitIrt})`,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(exchangeBalances.exchange, best.exchangePrimary),
              eq(exchangeBalances.asset, "IRT")
            )
          );

        const [inserted] = await db
          .insert(arbixExecutions)
          .values({
            mode: "PAPER",
            strategyType: best.strategyType,
            strategyLabel: best.strategyLabel,
            path: best.path,
            coin: best.coin,
            capitalIrt: best.capitalIrt,
            grossProfitIrt: best.grossProfitIrt,
            totalFeeIrt: best.totalFeeIrt,
            slippageIrt: best.slippageIrt,
            netProfitIrt: best.netProfitIrt,
            netProfitPct: Number(best.netProfitPct.toFixed(2)),
            executionMs: execMs,
            status: "FILLED",
            legsJson: JSON.stringify(best.legs),
            exchangeOrderIdsJson: JSON.stringify(["PAPER-TG-EXEC"]),
            telegramSent: true,
            telegramStatus: "SENT",
          })
          .returning();

        replyText = buildArbixTelegramReport({
          mode: "PAPER",
          strategyLabel: inserted.strategyLabel,
          path: inserted.path,
          capitalIrt: inserted.capitalIrt,
          netProfitIrt: inserted.netProfitIrt,
          netProfitPct: inserted.netProfitPct,
          totalFeeIrt: inserted.totalFeeIrt,
          slippageIrt: inserted.slippageIrt,
          executionMs: inserted.executionMs,
          status: inserted.status,
        });
      }
    }
    }
  } else {
    attachMenu = true;
    replyText = [
      `🤖 راهنمای دستورات و پنل شیشه‌ای — Arbix Pro`,
      `/menu — نمایش دکمه‌های شیشه‌ای کنترل سریع`,
      `/exec — اجرای بهترین سیگنال لحظه‌ای`,
      `/cap min — تنظیم روی کمترین سرمایه (۵۰ هزار ت)`,
      `/cap 100000 — تغییر سرمایه به مبلغ دلخواه`,
      `/compound — روشن/خاموش کردن رشد مرکب خودکار`,
      `/vault — بررسی وضعیت گاوصندوق و Chat ID`,
      `/status | /pnl | /wallets | /top | /heatmap | /rebalance`,
      `/paper | /live | /autoon | /autooff | /kill | /unlock`,
    ].join("\n");
  }

  const webAppRow: TelegramInlineButton[][] =
    publicBaseUrl && publicBaseUrl.startsWith("https://")
      ? [
          [
            {
              text: "📱 ورود بدون لاگین به داشبورد (Mini-App)",
              web_app: { url: publicBaseUrl },
            },
          ],
        ]
      : [];

  const finalKeyboard = customInlineKeyboard
    ? customInlineKeyboard
    : attachMenu
    ? [...webAppRow, ...ARBIX_INLINE_MENU]
    : undefined;

  if (returnOnly) {
    return {
      replyText,
      deliveryStatus: "SIMULATED",
      ...(finalKeyboard ? { inlineKeyboard: finalKeyboard } : {}),
    };
  }

  const res = await dispatchTelegramMessage({
    text: replyText,
    botToken: rawCfg?.telegramBotToken,
    chatId: rawCfg?.telegramChatId,
    inlineKeyboard: finalKeyboard,
  });

  return {
    replyText,
    deliveryStatus: res.deliveryStatus,
    ...(finalKeyboard ? { inlineKeyboard: finalKeyboard } : {}),
  };
}

let lastPollAtMs = 0;
let pollRunning = false;

/**
 * Polls Telegram getUpdates safely (only when no webhook is set) and processes
 * commands strictly from the authorized owner's Chat ID.
 */
export async function pollAuthorizedTelegramUpdates(
  publicBaseUrl?: string
): Promise<void> {
  const now = Date.now();
  if (pollRunning || now - lastPollAtMs < 4800) return;

  pollRunning = true;
  lastPollAtMs = now;

  try {
    const [cfg] = await db.select().from(arbixConfig).limit(1);
    if (!cfg) return;

    const creds = resolveEffectiveCredentials(cfg);
    if (!creds.telegramBotToken || !creds.telegramChatId) return;

    const apiBase = (
      cfg.telegramApiBaseUrl?.trim() ||
      process.env.TELEGRAM_API_BASE_URL?.trim() ||
      "https://api.telegram.org"
    ).replace(/\/+$/, "");
    const offset = cfg.lastTelegramUpdateId > 0 ? cfg.lastTelegramUpdateId + 1 : 0;
    const url = `${apiBase}/bot${creds.telegramBotToken}/getUpdates?offset=${offset}&limit=8&timeout=0`;

    const res = await fetch(url, {
      signal: AbortSignal.timeout(2200),
      cache: "no-store",
    });
    if (!res.ok) return;

    const json = (await res.json()) as {
      ok?: boolean;
      result?: Array<{
        update_id: number;
        message?: {
          date?: number;
          text?: string;
          chat?: { id?: number | string; username?: string };
        };
        callback_query?: {
          id?: string;
          data?: string;
          message?: {
            chat?: { id?: number | string; username?: string };
          };
        };
      }>;
    };

    if (!json.ok || !Array.isArray(json.result) || json.result.length === 0) {
      return;
    }

    let highestId = cfg.lastTelegramUpdateId;
    const authorizedId = creds.telegramChatId.trim().toLowerCase();

    for (const upd of json.result) {
      if (upd.update_id > highestId) {
        highestId = upd.update_id;
      }

      // 1. Handle Inline Button Callback Queries from Authorized Chat ID
      if (upd.callback_query?.data) {
        const cbChat = upd.callback_query.message?.chat;
        const cbChatId = String(cbChat?.id ?? "").trim().toLowerCase();
        const cbUser = cbChat?.username
          ? `@${cbChat.username.toLowerCase()}`
          : "";
        const isAuthCb =
          cbChatId === authorizedId || (cbUser && cbUser === authorizedId);

        if (isAuthCb) {
          if (upd.callback_query.id) {
            await answerTelegramCallbackQuery({
              callbackQueryId: upd.callback_query.id,
              botToken: creds.telegramBotToken,
            });
          }
          await processArbixBotCommand(upd.callback_query.data, publicBaseUrl);
        }
        continue;
      }

      // 2. Handle Standard Slash Text Messages from Authorized Chat ID
      const msg = upd.message;
      const text = msg?.text?.trim();
      if (!msg || !text) continue;

      const senderChatId = String(msg.chat?.id ?? "").trim().toLowerCase();
      const senderUsername = msg.chat?.username
        ? `@${msg.chat.username.toLowerCase()}`
        : "";

      const isAuthorized =
        senderChatId === authorizedId ||
        (senderUsername && senderUsername === authorizedId);

      if (!isAuthorized) continue;

      const msgTimeMs = (msg.date ?? 0) * 1000;
      const isRecent = msgTimeMs === 0 || now - msgTimeMs <= 10 * 60 * 1000;

      if (cfg.lastTelegramUpdateId === 0 && !isRecent) {
        continue;
      }

      await processArbixBotCommand(text, publicBaseUrl);
    }

    if (highestId > cfg.lastTelegramUpdateId) {
      await db
        .update(arbixConfig)
        .set({ lastTelegramUpdateId: highestId })
        .where(eq(arbixConfig.id, cfg.id));
    }
  } catch {
    // Non-blocking background poll; ignore transient network timeouts
  } finally {
    pollRunning = false;
  }
}
