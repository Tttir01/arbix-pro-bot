import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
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
import { normalizeHttpsBaseUrl, normalizeHttpsOrigin } from "./config-validation";
import { cancelResponseBody, readBoundedJson } from "./bounded-json";
import { recordTelegramPaperExecution } from "./telegram-paper-execution";

export const ARBIX_INLINE_MENU: TelegramInlineButton[][] = [
  [
    { text: "📊 بیلان سود (/pnl)", callback_data: "/pnl" },
    { text: "🛰 وضعیت (/status)", callback_data: "/status" },
  ],
  [
    { text: "🔥 ۳ سیگنال برتر (/top)", callback_data: "/top" },
    { text: "🧪 شبیه‌سازی بهترین PAPER (/exec)", callback_data: "/exec" },
  ],
  [
    { text: "💰 کمترین سرمایه 50K", callback_data: "/cap min" },
    { text: "💼 کیف‌پول‌ها (/wallets)", callback_data: "/wallets" },
  ],
  [
    { text: "🟡 کاغذی (PAPER)", callback_data: "/paper" },
    { text: "⛔ LIVE غیرفعال", callback_data: "/live" },
  ],
  [
    { text: "🌡 نقشه سود", callback_data: "/heatmap" },
    { text: "📊 پیشنهاد توازن", callback_data: "/rebalance" },
    { text: "📈 رشد مرکب", callback_data: "/compound" },
  ],
  [
    { text: "🟡 اجرای خودکار PAPER", callback_data: "/autoon" },
    { text: "⏸ توقف خودکار", callback_data: "/autooff" },
    { text: "🚨 توقف اضطراری", callback_data: "/kill" },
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
          ? "⛔️ LIVE قفل است؛ فقط PAPER مجاز است"
          : "🟡 شبیه‌سازی کاغذی (PAPER)"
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
      wallexLatencyMeasured: workspace.snapshot.stats.wallexLatencyMeasured,
      nobitexLatencyMeasured: workspace.snapshot.stats.nobitexLatencyMeasured,
      wallexStableQuoteObserved: workspace.snapshot.marketDataQuality.wallexStableQuoteObserved,
      nobitexStableQuoteObserved: workspace.snapshot.marketDataQuality.nobitexStableQuoteObserved,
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
      `🔥 سیگنال‌های قابل گزارش PAPER — Arbix Pro`,
      `سرمایه مبنا: ${formatInt(workspace.config.defaultCapitalIrt)} تومان`,
      ``,
      ...(topAll.length > 0
        ? topAll.map(
            (o, idx) =>
              `${idx + 1}) ${o.strategyLabel}\nمسیر: ${o.path}\nسود خالص تخمینی: ${formatSignedInt(
                o.netProfitIrt
              )} ت (${formatSignedPct(o.netProfitPct)}) | ${o.estimatedExecutionMs}ms`
          )
        : [
            `⛔️ هنوز سیگنالی منتشر نمی‌شود؛ timestamp منبع و عمق L2 تأیید نشده‌اند.`,
            `محاسبات PAPER سرکوب‌شده: ${workspace.snapshot.stats.suppressedOpportunityCount}.`,
          ]),
    ].join("\n\n");
  } else if (cmd === "/paper" && rawCfg) {
    await db
      .update(arbixConfig)
      .set({ tradingMode: "PAPER", updatedAt: new Date() })
      .where(eq(arbixConfig.id, rawCfg.id));
    replyText = `🟡 فرمان تلگرام اجرا شد:\nحالت سامانه روی «معامله کاغذی (PAPER)» قرار گرفت.`;
  } else if ((cmd === "/live" || cmd === "/live_confirm") && rawCfg) {
    await db
      .update(arbixConfig)
      .set({ tradingMode: "PAPER", autoExecuteEnabled: false, updatedAt: new Date() })
      .where(eq(arbixConfig.id, rawCfg.id));
    replyText = "⛔️ حالت LIVE و ارسال سفارش واقعی در این نسخه قفل است. سامانه روی PAPER نگه داشته شد؛ هیچ سفارش واقعی ارسال نشد.";
  } else if (cmd === "/autoon" && rawCfg) {
    if (rawCfg.killSwitchActive) {
      replyText = `⛔️ سپر توقف اضطراری (Kill-Switch) فعال است! ابتدا دستور /unlock را ارسال کنید.`;
    } else {
      await db
        .update(arbixConfig)
        .set({ autoExecuteEnabled: true, updatedAt: new Date() })
        .where(eq(arbixConfig.id, rawCfg.id));
      replyText = `🤖 فرمان تلگرام اجرا شد:\nپایش خودکار PAPER روشن شد؛ این حالت سفارش صرافی ثبت نمی‌کند.`;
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
        replyText = `⛔️ دکمه فعال است، اما سیگنال منتشر نمی‌شود؛ تازگی منبع/L2 تأیید نشده است. محاسبات PAPER سرکوب‌شده: ${workspace.snapshot.stats.suppressedOpportunityCount}.`;
      } else {
        replyText = [
          "⚠️ تأیید اجرای سیگنال PAPER",
          `رمزارز: ${best.coin}`,
          `مسیر: ${best.path}`,
          `سرمایه: ${formatInt(best.capitalIrt)} تومان`,
          `سود خالص تخمینی: ${formatSignedInt(best.netProfitIrt)} تومان (${formatSignedPct(best.netProfitPct)})`,
          "این شبیه‌سازی تضمین سود یا اجرای صرافی نیست.",
        ].join("\n");
        customInlineKeyboard = [[
          { text: "✅ تأیید شبیه‌سازی PAPER", callback_data: "/exec_confirm" },
          { text: "❌ لغو", callback_data: "/menu" },
        ]];
      }
    } else if (workspace.config.tradingMode === "LIVE") {
      await db.update(arbixConfig)
        .set({ tradingMode: "PAPER", autoExecuteEnabled: false, updatedAt: new Date() })
        .where(eq(arbixConfig.id, rawCfg.id));
      replyText = "⛔️ اجرای LIVE مسدود است؛ حالت PAPER شد و هیچ سفارشی به صرافی یا پل فرستاده نشد.";
    } else if (rawCfg.killSwitchActive) {
      replyText = "⛔️ سپر توقف اضطراری (Kill-Switch) فعال است؛ اجرای PAPER نیز انجام نشد.";
    } else {
      const best = [
        ...workspace.snapshot.triangularOpportunities,
        ...workspace.snapshot.twoWayOpportunities,
      ].sort((a, b) => b.netProfitIrt - a.netProfitIrt)[0];

      if (!best || best.netProfitIrt <= 0) {
        replyText = `⛔️ شبیه‌سازی انجام نشد؛ سیگنال به‌علت تأییدنشدن تازگی منبع/L2 منتشر نشده است. محاسبات PAPER سرکوب‌شده: ${workspace.snapshot.stats.suppressedOpportunityCount}.`;
      } else {
        // Recheck current mode, kill switch, order cap, and rolling loss under a
        // config-row lock; this confirmation must not trust the earlier snapshot.
        const result = await recordTelegramPaperExecution(db, {
          strategyType: best.strategyType,
          strategyLabel: best.strategyLabel,
          path: best.path,
          coin: best.coin,
          capitalIrt: best.capitalIrt,
          grossProfitIrt: best.grossProfitIrt,
          totalFeeIrt: best.totalFeeIrt,
          slippageIrt: best.slippageIrt,
          netProfitIrt: best.netProfitIrt,
          estimatedExecutionMs: Math.max(155, best.estimatedExecutionMs - 6),
          legs: best.legs,
        });

        if (result.kind === "rejected") {
          const rejectionText: Record<typeof result.rejection.reason, string> = {
            LIVE_EXECUTION_LOCKED: "⛔️ اجرای LIVE قفل است؛ شبیه‌سازی از راه تلگرام انجام نشد.",
            CONFIGURATION_UNAVAILABLE: "⛔️ پیکربندی اجرا در دسترس نیست؛ شبیه‌سازی انجام نشد.",
            KILL_SWITCH_ACTIVE: "⛔️ سپر توقف اضطراری فعال است؛ شبیه‌سازی انجام نشد.",
            INVALID_STORED_RISK_CONFIG: "⛔️ تنظیمات سپر ریسک نامعتبر است؛ شبیه‌سازی انجام نشد.",
            ORDER_CAP_EXCEEDED: "⛔️ سرمایهٔ سیگنال از سقف هر سفارش بیشتر است؛ شبیه‌سازی انجام نشد.",
            DAILY_LOSS_LIMIT: "⛔️ سقف زیان ۲۴ ساعت اخیر فعال است؛ شبیه‌سازی انجام نشد.",
            INVALID_EXECUTION: "⛔️ داده‌های سیگنال برای شبیه‌سازی معتبر نیستند.",
          };
          replyText = rejectionText[result.rejection.reason];
        } else {
          const inserted = result.execution;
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
      `/exec — درخواست شبیه‌سازی PAPER برای بهترین سیگنال`,
      `/cap min — تنظیم روی کمترین سرمایه (۵۰ هزار ت)`,
      `/cap 100000 — تغییر سرمایه به مبلغ دلخواه`,
      `/compound — روشن/خاموش کردن رشد مرکب خودکار`,
      `/vault — بررسی وضعیت گاوصندوق و Chat ID`,
      `/status | /pnl | /wallets | /top | /heatmap | /rebalance`,
      `/paper | /live | /autoon | /autooff | /kill | /unlock`,
    ].join("\n");
  }

  const safePublicBaseUrl = normalizeHttpsOrigin(publicBaseUrl);
  const webAppRow: TelegramInlineButton[][] = safePublicBaseUrl
    ? [
        [
          {
            text: "📱 ورود بدون لاگین به داشبورد (Mini-App)",
            web_app: { url: safePublicBaseUrl },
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

    const apiBase = normalizeHttpsBaseUrl(
      cfg.telegramApiBaseUrl?.trim() ||
      process.env.TELEGRAM_API_BASE_URL?.trim() ||
      "https://api.telegram.org"
    );
    if (!apiBase) return;
    const offset = cfg.lastTelegramUpdateId > 0 ? cfg.lastTelegramUpdateId + 1 : 0;
    const url = `${apiBase}/bot${creds.telegramBotToken}/getUpdates?offset=${offset}&limit=8&timeout=0`;

    const res = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(2200),
      cache: "no-store",
    });
    if (!res.ok) {
      cancelResponseBody(res);
      return;
    }

    const parsed = await readBoundedJson(res, 512 * 1024);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) return;
    const json = parsed.value as {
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

    if (!json.ok || !Array.isArray(json.result) || json.result.length === 0 || json.result.length > 8) {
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
