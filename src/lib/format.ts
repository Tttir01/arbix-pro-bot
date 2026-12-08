export interface ExecutionReportInput {
  mode: "PAPER" | "LIVE" | string;
  strategyLabel: string;
  path: string;
  capitalIrt: number;
  netProfitIrt: number;
  netProfitPct: number;
  totalFeeIrt: number;
  slippageIrt: number;
  executionMs: number;
  status: string;
}

export const MIN_EXCHANGE_CAPITAL_IRT = 50_000; // ۵۰,۰۰۰ تومان — کمترین سفارش مجاز صرافی والکس و نوبیتکس
export const MIN_TRIANGULAR_USDT_LEG_IRT = 90_000; // ~۱ تتر برای پله بازار تتری مثلثی

export const CAPITAL_PRESETS_IRT = [
  50_000,
  100_000,
  250_000,
  500_000,
  1_000_000,
  5_000_000,
  18_000_000,
];

export function formatInt(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return Math.round(value).toLocaleString("en-US");
}

/**
 * Formats Toman cleanly for both micro-capital (50K, 100K, 500K) and large capital (1M, 18M).
 */
export function formatCompactIrt(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value >= 1_000_000) {
    const m = value / 1_000_000;
    return Number.isInteger(m)
      ? `${m.toLocaleString("en-US")}M`
      : `${m.toFixed(1)}M`;
  }
  if (value >= 1_000) {
    const k = value / 1_000;
    return Number.isInteger(k)
      ? `${k.toLocaleString("en-US")}K`
      : `${k.toFixed(1)}K`;
  }
  return Math.round(value).toLocaleString("en-US");
}

export function formatSignedInt(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value);
  const absStr = Math.abs(rounded).toLocaleString("en-US");
  if (rounded > 0) return `+${absStr}`;
  if (rounded < 0) return `-${absStr}`;
  return "0";
}

export function formatSignedPct(value: number): string {
  if (!Number.isFinite(value)) return "0.00%";
  const absStr = Math.abs(value).toFixed(2);
  if (value > 0) return `+${absStr}%`;
  if (value < 0) return `-${absStr}%`;
  return "0.00%";
}

export function formatCoinPriceUsdt(price: number): string {
  if (!Number.isFinite(price)) return "0.00";
  if (price >= 1000) {
    return price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (price >= 1) {
    return price.toLocaleString("en-US", {
      minimumFractionDigits: 3,
      maximumFractionDigits: 3,
    });
  }
  return price.toLocaleString("en-US", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  });
}

export function formatCoinAmount(amount: number): string {
  if (!Number.isFinite(amount)) return "0";
  if (amount >= 1000) {
    return amount.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (amount >= 1) {
    return amount.toLocaleString("en-US", {
      minimumFractionDigits: 4,
      maximumFractionDigits: 4,
    });
  }
  return amount.toLocaleString("en-US", {
    minimumFractionDigits: 6,
    maximumFractionDigits: 6,
  });
}

/**
 * Generates the exact Arbix Pro Telegram execution report string.
 */
export function buildArbixTelegramReport(input: ExecutionReportInput): string {
  const isLiveVerified =
    input.mode === "LIVE" && input.status === "LIVE_VERIFIED";
  const isUnverifiedLive = input.mode === "LIVE" && !isLiveVerified;
  const modeText = isLiveVerified
    ? "🟢 LIVE (تطبیق‌شده با صرافی)"
    : isUnverifiedLive
      ? "⚠️ رکورد LIVE تاریخی/تأییدنشده"
      : "🟡 معامله کاغذی (PAPER)";

  const headerEmoji =
    input.status === "REJECTED"
      ? "❌"
      : isUnverifiedLive
        ? "⚠️"
        : input.netProfitIrt >= 0
          ? "✅"
          : "⚠️";

  const reportTitle = isLiveVerified
    ? "گزارش اجرای تأییدشدهٔ آربیتراژ"
    : isUnverifiedLive
      ? "گزارش رکورد LIVE تأییدنشده"
      : "گزارش شبیه‌سازی آربیتراژ";
  const statusText = isUnverifiedLive
    ? "UNVERIFIED (legacy LIVE record)"
    : input.mode !== "LIVE" && input.status === "FILLED"
      ? "SIMULATED (legacy PAPER record)"
      : input.status;

  return [
    `${headerEmoji} ${reportTitle} — Arbix Pro`,
    `حالت: ${modeText}`,
    `استراتژی: ${input.strategyLabel}`,
    `مسیر: `,
    `${input.path}`,
    ``,
    `سرمایه درگیر: `,
    `${formatInt(input.capitalIrt)} تومان`,
    `سود/زیان خالص: ${formatSignedInt(input.netProfitIrt)} تومان (${formatSignedPct(input.netProfitPct)})`,
    `کارمزد کل: ${formatInt(input.totalFeeIrt)} تومان | اسلیپیج: ${formatInt(input.slippageIrt)} تومان`,
    `زمان اجرا: ${Math.round(input.executionMs)}ms | وضعیت: ${statusText}`,
  ].join("\n");
}

export function buildArbixDailySummaryReport(params: {
  mode: string;
  totalExecutions: number;
  filledExecutions: number;
  winRatePct: number;
  cumulativeNetProfitIrt: number;
  cumulativeFeesIrt: number;
  cumulativeSlippageIrt: number;
  avgExecutionMs: number;
  bestStrategyLabel: string;
}): string {
  const modeText =
    params.mode === "LIVE"
      ? "⛔️ LIVE قفل است؛ رکوردهای LIVE تاریخی تأییدنشده‌اند"
      : "🟡 PAPER — نتیجه‌ها شبیه‌سازی‌اند";

  return [
    `📊 بیلان برآوردها و شبیه‌سازی‌ها — Arbix Pro`,
    `حالت فعال: ${modeText}`,
    `تعداد کل رکوردها: ${params.totalExecutions} (${params.filledExecutions} تکمیل‌شده/شبیه‌سازی‌شده)`,
    `نرخ برد (Win Rate): ${Math.round(params.winRatePct)}%`,
    ``,
    `سود/زیان محاسباتی کل: ${formatSignedInt(params.cumulativeNetProfitIrt)} تومان`,
    `برآورد کارمزد: ${formatInt(params.cumulativeFeesIrt)} تومان`,
    `برآورد اسلیپیج: ${formatInt(params.cumulativeSlippageIrt)} تومان`,
    `میانگین زمان مدل/شبیه‌سازی: ${Math.round(params.avgExecutionMs)}ms`,
    `برترین استراتژی بر اساس برآوردها: ${params.bestStrategyLabel}`,
  ].join("\n");
}

export function buildArbixStatusReport(params: {
  mode: string;
  autoExecute: boolean;
  killSwitch: boolean;
  wallexUsdtIrt: number;
  nobitexUsdtIrt: number;
  wallexLatencyMs: number;
  nobitexLatencyMs: number;
  wallexLatencyMeasured: boolean;
  nobitexLatencyMeasured: boolean;
  wallexStableQuoteObserved: boolean;
  nobitexStableQuoteObserved: boolean;
  minNetProfitPct: number;
  defaultCapitalIrt: number;
}): string {
  const isLiveLocked = params.mode === "LIVE";
  const modeText = isLiveLocked
    ? "⛔️ LIVE قفل است؛ سفارش واقعی ارسال نمی‌شود"
    : "🟡 شبیه‌سازی کاغذی (PAPER)";
  const paperAutomationActive = params.autoExecute && !isLiveLocked;

  return [
    `🛰 وضعیت سامانه — Arbix Pro`,
    `حالت معاملاتی: ${modeText}`,
    `پایش خودکار PAPER: ${paperAutomationActive ? "🟡 روشن (فقط شبیه‌سازی)" : "⚪️ خاموش"}`,
    `سپر توقف اضطراری: ${params.killSwitch ? "🔴 فعال (LOCKED)" : "🟢 عادی (READY)"}`,
    ``,
    `${params.wallexStableQuoteObserved ? `تیکر مشاهده‌شدهٔ USDT/IRT والکس (زمان منبع تأییدنشده): ${formatInt(params.wallexUsdtIrt)} ت` : "نرخ مشاهده‌شدهٔ USDT/IRT والکس در دسترس نیست؛ مقدار مدل‌شده پنهان است"} | پاسخ API: ${params.wallexLatencyMeasured ? `${params.wallexLatencyMs}ms` : "نامشخص"}`,
    `${params.nobitexStableQuoteObserved ? `تیکر مشاهده‌شدهٔ USDT/IRT نوبیتکس (زمان منبع تأییدنشده): ${formatInt(params.nobitexUsdtIrt)} ت` : "نرخ مشاهده‌شدهٔ USDT/IRT نوبیتکس در دسترس نیست؛ مقدار مدل‌شده پنهان است"} | پاسخ API: ${params.nobitexLatencyMeasured ? `${params.nobitexLatencyMs}ms` : "نامشخص"}`,
    `تازگی زمان منبع تأیید نشده؛ عمق بازار مدل‌شده و LIVE قفل است.`,
    `سرمایهٔ مبنای شبیه‌سازی: ${formatInt(params.defaultCapitalIrt)} تومان | حداقل سود فرضی: +${params.minNetProfitPct}%`,
  ].join("\n");
}

export function buildArbixRebalanceReport(params: {
  mode: string;
  fromExchangeFa: string;
  toExchangeFa: string;
  asset: string;
  amount: number;
  network: string;
  networkFeeAsset: number;
  networkFeeIrt: number;
  status: string;
  txRef: string;
}): string {
  const isLive = params.mode === "LIVE";
  const modeText = isLive
    ? "⛔ انتقال واقعی غیرفعال (LIVE locked)"
    : "🟡 شبیه‌سازی انتقال (PAPER) — بدون تراکنش شبکه";

  return [
    `🔄 ${isLive ? "گزارش توازن موجودی" : "گزارش شبیه‌سازی توازن موجودی"} — Arbix Pro`,
    `حالت: ${modeText}`,
    `مسیر فرضی: ${params.fromExchangeFa} ← ${params.toExchangeFa}`,
    `دارایی و مقدار: ${
      params.asset === "IRT"
        ? `${formatInt(params.amount)} تومان`
        : `${formatCoinAmount(params.amount)} ${params.asset}`
    }`,
    `شبکهٔ انتخاب‌شدهٔ شبیه‌سازی: ${params.network}`,
    `کارمزد شبکه: ${
      params.asset === "IRT"
        ? `${formatInt(params.networkFeeIrt)} تومان`
        : `${params.networkFeeAsset} ${params.asset} (${formatInt(params.networkFeeIrt)} تومان)`
    }`,
    `شناسهٔ محلی PAPER (نه شناسهٔ تراکنش): ${params.txRef} | وضعیت: ${params.status}`,
  ].join("\n");
}

export function formatTimeAgoFa(dateInput: Date | string): string {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 5) return "هم‌اکنون";
  if (diffSec < 60) return `${diffSec} ثانیه پیش`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} دقیقه پیش`;
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return `${diffHour} ساعت پیش`;
  const diffDay = Math.floor(diffHour / 24);
  return `${diffDay} روز پیش`;
}
