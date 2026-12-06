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
  const isLive = input.mode === "LIVE";
  const modeText = isLive
    ? "🟢 معامله واقعی (LIVE)"
    : "🟡 معامله کاغذی (PAPER)";

  const headerEmoji =
    input.status === "REJECTED"
      ? "❌"
      : input.netProfitIrt >= 0
      ? "✅"
      : "⚠️";

  return [
    `${headerEmoji} گزارش اجرای آربیتراژ — Arbix Pro`,
    `حالت: ${modeText}`,
    `استراتژی: ${input.strategyLabel}`,
    `مسیر: `,
    `${input.path}`,
    ``,
    `سرمایه درگیر: `,
    `${formatInt(input.capitalIrt)} تومان`,
    `سود/زیان خالص: ${formatSignedInt(input.netProfitIrt)} تومان (${formatSignedPct(input.netProfitPct)})`,
    `کارمزد کل: ${formatInt(input.totalFeeIrt)} تومان | اسلیپیج: ${formatInt(input.slippageIrt)} تومان`,
    `زمان اجرا: ${Math.round(input.executionMs)}ms | وضعیت: ${input.status}`,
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
      ? "🟢 معامله واقعی (LIVE)"
      : "🟡 معامله کاغذی (PAPER)";

  return [
    `📊 بیلان عملکرد آربیتراژ — Arbix Pro`,
    `حالت فعال: ${modeText}`,
    `تعداد کل اجراها: ${params.totalExecutions} (${params.filledExecutions} FILLED)`,
    `نرخ برد (Win Rate): ${Math.round(params.winRatePct)}%`,
    ``,
    `سود/زیان خالص کل: ${formatSignedInt(params.cumulativeNetProfitIrt)} تومان`,
    `کارمزد کل پرداختی: ${formatInt(params.cumulativeFeesIrt)} تومان`,
    `مجموع اسلیپیج: ${formatInt(params.cumulativeSlippageIrt)} تومان`,
    `میانگین سرعت اجرا: ${Math.round(params.avgExecutionMs)}ms`,
    `برترین موتور سودده: ${params.bestStrategyLabel}`,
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
  minNetProfitPct: number;
  defaultCapitalIrt: number;
}): string {
  const modeText =
    params.mode === "LIVE"
      ? "🟢 معامله واقعی (LIVE)"
      : "🟡 معامله کاغذی (PAPER)";

  return [
    `🛰 وضعیت لحظه‌ای سامانه — Arbix Pro`,
    `حالت معاملاتی: ${modeText}`,
    `ربات خودکار: ${params.autoExecute ? "🟢 روشن (ACTIVE)" : "⚪️ خاموش (IDLE)"}`,
    `سپر توقف اضطراری: ${params.killSwitch ? "🔴 فعال (LOCKED)" : "🟢 عادی (READY)"}`,
    ``,
    `تتر والکس: ${formatInt(params.wallexUsdtIrt)} ت (${params.wallexLatencyMs}ms)`,
    `تتر نوبیتکس: ${formatInt(params.nobitexUsdtIrt)} ت (${params.nobitexLatencyMs}ms)`,
    `سرمایه هر پله: ${formatInt(params.defaultCapitalIrt)} تومان | حداقل سود: +${params.minNetProfitPct}%`,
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
  const modeText =
    params.mode === "LIVE"
      ? "🟢 انتقال واقعی (LIVE)"
      : "🟡 انتقال کاغذی (PAPER)";

  return [
    `🔄 گزارش توازن موجودی — Arbix Pro`,
    `حالت: ${modeText}`,
    `مسیر انتقال: ${params.fromExchangeFa} ← ${params.toExchangeFa}`,
    `دارایی و مقدار: ${
      params.asset === "IRT"
        ? `${formatInt(params.amount)} تومان`
        : `${formatCoinAmount(params.amount)} ${params.asset}`
    }`,
    `شبکه انتقال: ${params.network}`,
    `کارمزد شبکه: ${
      params.asset === "IRT"
        ? `${formatInt(params.networkFeeIrt)} تومان`
        : `${params.networkFeeAsset} ${params.asset} (${formatInt(params.networkFeeIrt)} تومان)`
    }`,
    `کد پیگیری: ${params.txRef} | وضعیت: ${params.status}`,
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
