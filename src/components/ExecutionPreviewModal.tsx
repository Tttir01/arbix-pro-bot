"use client";

import React, { useState, useMemo } from "react";
import {
  X,
  Zap,
  Send,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Layers,
} from "lucide-react";
import { ArbixOpportunity } from "@/lib/arbitrage-engine";
import {
  buildArbixTelegramReport,
  CAPITAL_PRESETS_IRT,
  formatCoinPriceUsdt,
  formatCompactIrt,
  formatInt,
  formatSignedInt,
  formatSignedPct,
  MIN_EXCHANGE_CAPITAL_IRT,
} from "@/lib/format";

interface ExecutionPreviewModalProps {
  opportunity: ArbixOpportunity | null;
  tradingMode: "PAPER" | "LIVE";
  onClose: () => void;
  onExecuted: (reportText: string) => Promise<void>;
}

export function ExecutionPreviewModal({
  opportunity,
  tradingMode,
  onClose,
  onExecuted,
}: ExecutionPreviewModalProps) {
  const [capitalIrt, setCapitalIrt] = useState<number>(
    opportunity?.capitalIrt ?? 100_000
  );
  const [sliceCount, setSliceCount] = useState<1 | 2 | 3 | 4>(1);
  const [sliceProgress, setSliceProgress] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const calc = useMemo(() => {
    if (!opportunity) return null;
    const cap = Math.max(
      MIN_EXCHANGE_CAPITAL_IRT * sliceCount,
      Math.round(capitalIrt || MIN_EXCHANGE_CAPITAL_IRT)
    );
    const sliceCap = Math.max(MIN_EXCHANGE_CAPITAL_IRT, Math.round(cap / sliceCount));
    const scaleRatio = sliceCap / Math.max(1, opportunity.capitalIrt);

    const grossProfitIrt = Math.round(
      cap * (opportunity.grossSpreadPct / 100)
    );
    const totalFeeIrt = Math.round(cap * (opportunity.totalFeePct / 100));
    // Splitting order into N smaller TWAP slices significantly reduces market impact slippage
    const dynamicSlippagePct = Math.min(
      0.45,
      opportunity.slippagePct * Math.pow(scaleRatio, 0.38)
    );
    const slippageIrt = Math.round(cap * (dynamicSlippagePct / 100));
    const netProfitIrt = grossProfitIrt - totalFeeIrt - slippageIrt;
    const netProfitPct = (netProfitIrt / cap) * 100;

    const previewReport = buildArbixTelegramReport({
      mode: tradingMode,
      strategyLabel:
        sliceCount > 1
          ? `${opportunity.strategyLabel} [TWAP×${sliceCount}]`
          : opportunity.strategyLabel,
      path: opportunity.path,
      capitalIrt: cap,
      netProfitIrt,
      netProfitPct,
      totalFeeIrt,
      slippageIrt,
      executionMs: opportunity.estimatedExecutionMs * sliceCount,
      status: tradingMode === "LIVE" ? "LIVE_EXECUTION_LOCKED" : "SIMULATED",
    });

    return {
      cap,
      sliceCap,
      grossProfitIrt,
      totalFeeIrt,
      slippageIrt,
      netProfitIrt,
      netProfitPct,
      previewReport,
    };
  }, [opportunity, capitalIrt, sliceCount, tradingMode]);

  if (!opportunity || !calc) return null;

  async function handleConfirmExecute() {
    if (!opportunity || !calc) return;
    if (tradingMode === "LIVE") {
      setErrorMsg("LIVE قفل است؛ از این پنجره هیچ سفارش واقعی ثبت نمی‌شود.");
      return;
    }
    setSubmitting(true);
    setSliceProgress(0);
    setErrorMsg(null);
    try {
      let lastReport = "";
      for (let i = 1; i <= sliceCount; i++) {
        setSliceProgress(i);
        const perGross = Math.round(calc.grossProfitIrt / sliceCount);
        const perFee = Math.round(calc.totalFeeIrt / sliceCount);
        const perSlip = Math.round(calc.slippageIrt / sliceCount);
        const perNet = perGross - perFee - perSlip;

        const res = await fetch("/api/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            strategyType: opportunity.strategyType,
            strategyLabel:
              sliceCount > 1
                ? `${opportunity.strategyLabel} (${i}/${sliceCount})`
                : opportunity.strategyLabel,
            path: opportunity.path,
            coin: opportunity.coin,
            exchangePrimary: opportunity.exchangePrimary,
            exchangeSecondary: opportunity.exchangeSecondary,
            capitalIrt: calc.sliceCap,
            grossProfitIrt: perGross,
            totalFeeIrt: perFee,
            slippageIrt: perSlip,
            netProfitIrt: perNet,
            estimatedExecutionMs: opportunity.estimatedExecutionMs,
            status: "SIMULATED",
            legs: opportunity.legs,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.error || "خطا در اجرای سفارش");
        }
        lastReport = json.reportText;
        if (i < sliceCount) {
          await new Promise((r) => setTimeout(r, 380));
        }
      }
      await onExecuted(lastReport);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطا در ارتباط با سرور");
    } finally {
      setSubmitting(false);
      setSliceProgress(0);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#0B1220] shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-[#0B1220]/95 px-6 py-4 backdrop-blur">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                tradingMode === "LIVE"
                  ? "bg-rose-500/20 text-rose-300 border border-rose-500/40"
                  : "bg-amber-500/20 text-amber-300 border border-amber-500/40"
              }`}
            >
              {tradingMode === "LIVE"
                ? "⛔ LIVE غیرفعال"
                : "🟡 شبیه‌سازی PAPER"}
            </span>
            <h2 className="text-base font-extrabold text-white">
              پیش‌نمایش {opportunity.strategyLabel} —{" "}
              <span className="font-num text-sky-400" dir="ltr">
                {opportunity.coin}
              </span>
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700/80 bg-slate-800/60 p-1.5 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {tradingMode === "LIVE" ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs leading-6 text-rose-100">
              <strong>⛔ ارسال سفارش LIVE در این نسخه قفل است.</strong>
              <p>این پنجره فقط می‌تواند PAPER را شبیه‌سازی کند. درخواست LIVE از رابط و سرور رد می‌شود.</p>
            </div>
          ) : (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs leading-6 text-amber-100">
              <strong>شبیه‌سازی PAPER — سفارش صرافی ثبت نمی‌شود.</strong>
              <p>سود، کارمزد، اسلیپیج و نتیجهٔ این پنجره تخمینی و شبیه‌سازی‌شده‌اند.</p>
            </div>
          )}
          {/* Path Banner */}
          <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4 text-center">
            <div className="text-xs text-slate-400">مسیر محاسباتی فرصت (بدون ثبت سفارش)</div>
            <div
              className="font-num mt-1.5 text-base font-extrabold text-emerald-300"
              dir="ltr"
            >
              {opportunity.path}
            </div>
            <div className="mt-1.5 flex items-center justify-center gap-3 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5 text-sky-400" />
                زمان فرضی شبیه‌سازی:{" "}
                <strong className="font-num text-slate-200">
                  {opportunity.estimatedExecutionMs}ms
                </strong>
              </span>
              <span>•</span>
              <span>{opportunity.inventoryNote}</span>
            </div>
          </div>

          {/* Capital Input & Micro-Capital Presets */}
          <div className="rounded-xl border border-slate-800 bg-[#0F172A]/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-xs font-semibold text-slate-300">
                سرمایهٔ فرضی شبیه‌سازی (تومان) — حداقل مقدار:{" "}
                <span className="font-num text-emerald-300">
                  {formatInt(MIN_EXCHANGE_CAPITAL_IRT)} تومان
                </span>
              </label>
              <button
                type="button"
                onClick={() => setCapitalIrt(MIN_EXCHANGE_CAPITAL_IRT)}
                className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/25"
              >
                انتخاب کمترین سرمایه (50K)
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="number"
                dir="ltr"
                min={MIN_EXCHANGE_CAPITAL_IRT}
                step={50_000}
                value={capitalIrt}
                onChange={(e) => setCapitalIrt(Number(e.target.value))}
                className="font-num min-w-[140px] flex-1 rounded-xl border border-slate-700 bg-[#070B14] px-3.5 py-2 text-sm font-bold text-white focus:border-emerald-500 focus:outline-none"
              />
              {CAPITAL_PRESETS_IRT.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCapitalIrt(preset)}
                  className={`font-num rounded-xl border px-2.5 py-2 text-xs font-bold transition ${
                    capitalIrt === preset
                      ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-300"
                      : "border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-600"
                  }`}
                >
                  {formatCompactIrt(preset)} ت
                </button>
              ))}
            </div>
            {/* Smart TWAP Order Slicer */}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-3 text-xs">
              <span className="text-slate-300">
                تقسیم مقدار فرضی شبیه‌سازی (`TWAP`):
              </span>
              <div className="flex items-center gap-1.5">
                {([1, 2, 3, 4] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => setSliceCount(cnt)}
                    className={`font-num rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                      sliceCount === cnt
                        ? "border-sky-500/60 bg-sky-500/20 text-sky-300"
                        : "border-slate-700 bg-[#070B14] text-slate-400"
                    }`}
                  >
                    {cnt === 1 ? "یکجا (1x)" : `${cnt} برش (${formatCompactIrt(Math.max(MIN_EXCHANGE_CAPITAL_IRT, Math.round(capitalIrt / cnt)))})`}
                  </button>
                ))}
              </div>
            </div>

          </div>

          {/* Grid: Left = Order Legs, Right = Exact Telegram Output Preview */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {/* Order Legs */}
            <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4">
              <div className="mb-3 flex items-center gap-2 text-xs font-bold text-sky-300">
                <Layers className="h-4 w-4" />
                <span>پله‌های محاسباتی ({opportunity.legs.length})</span>
              </div>
              <div className="space-y-2.5">
                {opportunity.legs.map((leg) => (
                  <div
                    key={leg.step}
                    className="rounded-lg border border-slate-800/90 bg-[#0D1526] p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-white">
                        پله {leg.step}: {leg.sideFa}
                      </span>
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                        {leg.exchangeFa}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-num text-slate-200" dir="ltr">
                        {leg.pair} @{" "}
                        {leg.pair.endsWith("/IRT")
                          ? `${formatInt(leg.price)} IRT`
                          : `${formatCoinPriceUsdt(leg.price)} USDT`}
                      </span>
                      <span className="font-num text-amber-300" dir="ltr">
                        کارمزد {leg.feePct}%
                      </span>
                    </div>
                    {leg.vwapPrice && (
                      <div className="font-num mt-1 text-[10.5px] text-sky-400" dir="ltr">
                        VWAP Fill: ~{formatInt(leg.vwapPrice)} IRT
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Financial Summary */}
              <div className="mt-4 space-y-1.5 border-t border-slate-800 pt-3 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">سود ناخالص:</span>
                  <span className="font-num text-sky-300" dir="ltr">
                    {formatSignedInt(calc.grossProfitIrt)} تومان
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">کارمزد کل صرافی:</span>
                  <span className="font-num text-amber-300" dir="ltr">
                    {formatInt(calc.totalFeeIrt)} تومان
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-400">اسلیپیج تخمینی:</span>
                  <span className="font-num text-rose-300" dir="ltr">
                    {formatInt(calc.slippageIrt)} تومان
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-800/80 pt-1.5 font-bold">
                  <span className="text-white">سود/زیان خالص:</span>
                  <span
                    className={`font-num ${
                      calc.netProfitIrt >= 0
                        ? "text-emerald-400"
                        : "text-rose-400"
                    }`}
                    dir="ltr"
                  >
                    {formatSignedInt(calc.netProfitIrt)} تومان (
                    {formatSignedPct(calc.netProfitPct)})
                  </span>
                </div>
              </div>
            </div>

            {/* Live Telegram Report Preview */}
            <div className="flex flex-col justify-between rounded-xl border border-[#243447] bg-[#131D29] p-4">
              <div>
                <div className="mb-2.5 flex items-center gap-2 text-xs font-bold text-sky-300">
                  <Send className="h-3.5 w-3.5" />
                  <span>پیش‌نمایش پیام ارسالی به تلگرام</span>
                </div>
                <div className="rounded-xl border border-[#243447] bg-[#182533] p-3.5">
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-6 text-slate-100">
                    {calc.previewReport}
                  </pre>
                </div>
              </div>

              <div className="mt-3 text-[11px] text-slate-400">
                پس از ثبت نتیجهٔ شبیه‌سازی PAPER، گزارش ذخیره می‌شود؛ در صورت فعال بودن تنظیم تلگرام، پیام اطلاع‌رسانی نیز ارسال می‌شود. هیچ سفارشی به صرافی نمی‌رود.
              </div>
            </div>
          </div>

          {/* Modelled depth estimate — not an exchange L2 order book */}
          {opportunity.asksLadder?.length > 0 && opportunity.bidsLadder?.length > 0 && (
            <div>
              <p className="mb-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-[11px] leading-5 text-amber-100/80">
                عمق پنج‌سطحی زیر برآورد مدل است، نه دفتر سفارش L2 تأییدشده از صرافی؛ از آن برای تصمیم LIVE استفاده نکنید.
              </p>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-[#070B14] p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-rose-300">
                    صف فروش ۵ لایه ({opportunity.coin}/IRT Asks)
                  </span>
                  <span className="text-[10.5px] text-slate-500">تجمعی (تومان)</span>
                </div>
                <div className="space-y-1 text-[11px]">
                  {opportunity.asksLadder.map((lvl) => {
                    const maxCum =
                      opportunity.asksLadder[opportunity.asksLadder.length - 1]
                        ?.cumulativeIrt || 1;
                    const pct = Math.min(100, (lvl.cumulativeIrt / maxCum) * 100);
                    return (
                      <div
                        key={lvl.level}
                        className="relative flex items-center justify-between overflow-hidden rounded px-2 py-1"
                      >
                        <div
                          className="pointer-events-none absolute inset-y-0 left-0 bg-rose-500/12"
                          style={{ width: `${pct}%` }}
                        />
                        <span className="font-num relative z-10 text-rose-300" dir="ltr">
                          {formatInt(lvl.price)}
                        </span>
                        <span className="font-num relative z-10 text-slate-400" dir="ltr">
                          {lvl.volumeAsset.toFixed(3)} {opportunity.coin}
                        </span>
                        <span className="font-num relative z-10 text-slate-300" dir="ltr">
                          {Math.round(lvl.cumulativeIrt / 1_000_000)}M
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#070B14] p-3.5">
                <div className="mb-2 flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-300">
                    صف خرید ۵ لایه ({opportunity.coin}/IRT Bids)
                  </span>
                  <span className="text-[10.5px] text-slate-500">تجمعی (تومان)</span>
                </div>
                <div className="space-y-1 text-[11px]">
                  {opportunity.bidsLadder.map((lvl) => {
                    const maxCum =
                      opportunity.bidsLadder[opportunity.bidsLadder.length - 1]
                        ?.cumulativeIrt || 1;
                    const pct = Math.min(100, (lvl.cumulativeIrt / maxCum) * 100);
                    return (
                      <div
                        key={lvl.level}
                        className="relative flex items-center justify-between overflow-hidden rounded px-2 py-1"
                      >
                        <div
                          className="pointer-events-none absolute inset-y-0 left-0 bg-emerald-500/12"
                          style={{ width: `${pct}%` }}
                        />
                        <span className="font-num relative z-10 text-emerald-300" dir="ltr">
                          {formatInt(lvl.price)}
                        </span>
                        <span className="font-num relative z-10 text-slate-400" dir="ltr">
                          {lvl.volumeAsset.toFixed(3)} {opportunity.coin}
                        </span>
                        <span className="font-num relative z-10 text-slate-300" dir="ltr">
                          {Math.round(lvl.cumulativeIrt / 1_000_000)}M
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
            >
              انصراف
            </button>
            <button
              type="button"
              disabled={submitting || tradingMode === "LIVE"}
              onClick={handleConfirmExecute}
              className="flex items-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {submitting ? (
                <span>
                  {sliceCount > 1
                    ? `در حال شبیه‌سازی بخش ${sliceProgress} از ${sliceCount}...`
                    : "در حال ثبت شبیه‌سازی..."}
                </span>
              ) : (
                <>
                  <Zap className="h-4 w-4" />
                  <span>
                    {tradingMode === "LIVE"
                      ? "LIVE قفل است؛ ارسال سفارش غیرفعال"
                      : sliceCount > 1
                        ? `ثبت شبیه‌سازی PAPER در ${sliceCount} بخش + گزارش تلگرام`
                        : "ثبت شبیه‌سازی PAPER + گزارش تلگرام"}
                  </span>
                  <CheckCircle2 className="h-4 w-4" />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
