"use client";

import React, { useState } from "react";
import {
  Scale,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Star,
  Bot,
  Power,
  Send,
  SlidersHorizontal,
  Save,
} from "lucide-react";
import { ArbixCoinRuleRow, RebalanceTransferRow } from "@/db/schema";
import { InventorySkewRecommendation } from "@/lib/workspace-data";
import {
  formatCoinAmount,
  formatCompactIrt,
  formatInt,
  formatTimeAgoFa,
  MIN_EXCHANGE_CAPITAL_IRT,
} from "@/lib/format";

interface RebalanceAndCoinRulesPanelProps {
  skewRecommendations: InventorySkewRecommendation[];
  transfers: RebalanceTransferRow[];
  coinRules: ArbixCoinRuleRow[];
  syncCoinCapitalsToGlobal: boolean;
  onRefresh: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export function RebalanceAndCoinRulesPanel({
  skewRecommendations,
  transfers,
  coinRules,
  syncCoinCapitalsToGlobal,
  onRefresh,
  onShowToast,
}: RebalanceAndCoinRulesPanelProps) {
  const [executingAsset, setExecutingAsset] = useState<string | null>(null);
  const [settlingTransferId, setSettlingTransferId] = useState<number | null>(
    null
  );
  const [instantMode, setInstantMode] = useState<boolean>(true);

  // Coin rule inline edit state
  const [editingCoin, setEditingCoin] = useState<string | null>(null);
  const [editCapIrt, setEditCapIrt] = useState<number>(0);
  const [editMinPct, setEditMinPct] = useState<number>(0);
  const [savingCoin, setSavingCoin] = useState<string | null>(null);

  async function handleExecuteRebalance(rec: InventorySkewRecommendation) {
    if (rec.recommendedAmount <= 0) return;
    setExecutingAsset(rec.asset);
    try {
      const res = await fetch("/api/rebalance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromExchange: rec.fromExchange,
          toExchange: rec.toExchange,
          asset: rec.asset,
          amount: rec.recommendedAmount,
          network: rec.network,
          networkFeeAsset: rec.networkFeeAsset,
          networkFeeIrt: rec.networkFeeIrt,
          estimatedMinutes: rec.estimatedMinutes,
          instantSettle: instantMode,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        onShowToast(json.error || "خطا در شبیه‌سازی توازن");
        return;
      }
      await onRefresh();
      onShowToast(
        `🔄 شبیه‌سازی توازن ${rec.asset} (${rec.fromExchangeFa} ← ${rec.toExchangeFa}) ثبت شد؛ هیچ انتقال واقعی انجام نشد.`
      );
    } finally {
      setExecutingAsset(null);
    }
  }

  async function handleSettleTransfer(id: number) {
    setSettlingTransferId(id);
    try {
      const res = await fetch("/api/rebalance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        await onRefresh();
        onShowToast("سناریوی انتقال PAPER تکمیل شد؛ هیچ واریز شبکه‌ای انجام نشد.");
      }
    } finally {
      setSettlingTransferId(null);
    }
  }

  async function handleQuickToggleRule(
    rule: ArbixCoinRuleRow,
    field: "isEnabled" | "autoBotAllowed" | "isPinned"
  ) {
    setSavingCoin(rule.coin);
    try {
      await fetch("/api/coin-rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coin: rule.coin,
          [field]: !rule[field],
        }),
      });
      await onRefresh();
    } finally {
      setSavingCoin(null);
    }
  }

  async function handleSaveCoinCustomParams(coin: string) {
    setSavingCoin(coin);
    try {
      const res = await fetch("/api/coin-rules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          coin,
          customCapitalIrt: editCapIrt,
          minProfitOverridePct: editMinPct,
        }),
      });
      if (res.ok) {
        setEditingCoin(null);
        await onRefresh();
        onShowToast(`تنظیمات اختصاصی رمزارز ${coin} ذخیره شد.`);
      }
    } finally {
      setSavingCoin(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* SECTION 1: Smart Inventory Skew Detector & Rebalance Planner */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-sky-500/15 p-2.5 text-sky-400">
              <Scale className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                شبیه‌ساز توازن موجودی (والکس ↔ نوبیتکس)
              </h2>
              <p className="text-xs text-slate-400">
                موجودی‌های نمایش‌داده‌شده ممکن است دادهٔ دستی یا read-only باشند. این ابزار فقط دفتر محلی PAPER را تغییر می‌دهد؛ هیچ دارایی یا تراکنشی در صرافی/بلاکچین جابه‌جا نمی‌شود.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-slate-800 bg-[#070B14] p-1.5 text-xs">
            <button
              type="button"
              onClick={() => setInstantMode(true)}
              className={`rounded-lg px-3 py-1 font-bold transition ${
                instantMode
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-slate-400"
              }`}
            >
              اعمال آنی در شبیه‌سازی
            </button>
            <button
              type="button"
              onClick={() => setInstantMode(false)}
              className={`rounded-lg px-3 py-1 font-bold transition ${
                !instantMode
                  ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  : "text-slate-400"
              }`}
            >
              شبیه‌سازی حالت انتظار
            </button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          {skewRecommendations.map((rec) => {
            const isBusy = executingAsset === rec.asset;
            return (
              <div
                key={rec.asset}
                className={`rounded-xl border p-4 transition ${
                  rec.severity === "skewed"
                    ? "border-amber-500/45 bg-amber-500/5"
                    : "border-slate-800 bg-[#070B14]"
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-num text-sm font-extrabold text-white">
                      {rec.asset}
                    </span>
                    <span className="text-xs text-slate-400">({rec.nameFa})</span>
                  </div>

                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[10.5px] font-bold ${
                      rec.severity === "skewed"
                        ? "bg-amber-500/20 text-amber-300"
                        : rec.severity === "moderate"
                        ? "bg-sky-500/15 text-sky-300"
                        : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {rec.severity === "skewed"
                      ? "نیازمند توازن"
                      : rec.severity === "moderate"
                      ? "انحراف جزئی"
                      : "متعادل ۵۰/۵۰ ✓"}
                  </span>
                </div>

                {/* Distribution Bar */}
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className="font-num text-sky-300" dir="ltr">
                      والکس: {Math.round(rec.wallexSharePct)}% (
                      {rec.asset === "IRT"
                        ? `${Math.round(rec.wallexAmount / 1_000_000)}M`
                        : formatCoinAmount(rec.wallexAmount)}
                      )
                    </span>
                    <span className="font-num text-purple-300" dir="ltr">
                      نوبیتکس: {Math.round(rec.nobitexSharePct)}% (
                      {rec.asset === "IRT"
                        ? `${Math.round(rec.nobitexAmount / 1_000_000)}M`
                        : formatCoinAmount(rec.nobitexAmount)}
                      )
                    </span>
                  </div>
                  <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="bg-sky-500 transition-all"
                      style={{ width: `${rec.wallexSharePct}%` }}
                    />
                    <div
                      className="bg-purple-500 transition-all"
                      style={{ width: `${rec.nobitexSharePct}%` }}
                    />
                  </div>
                </div>

                {/* Action Row */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2.5 text-[11px]">
                  <div className="text-slate-400">
                    پیشنهاد:{" "}
                    <strong className="font-num text-slate-200" dir="ltr">
                      {rec.asset === "IRT"
                        ? `${formatInt(rec.recommendedAmount)} ت`
                        : `${formatCoinAmount(rec.recommendedAmount)} ${rec.asset}`}
                    </strong>{" "}
                    از {rec.fromExchangeFa} به {rec.toExchangeFa} • شبکه{" "}
                    <span className="font-num text-sky-300">{rec.network}</span> (کارمزد{" "}
                    {formatInt(rec.networkFeeIrt)} ت)
                  </div>

                  {rec.recommendedAmount > 0 && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleExecuteRebalance(rec)}
                      className="flex items-center gap-1 rounded-lg bg-sky-500/20 px-2.5 py-1.5 font-bold text-sky-300 border border-sky-500/40 transition hover:bg-sky-500 hover:text-slate-950 disabled:opacity-50"
                    >
                      <Send className="h-3 w-3" />
                      <span>{isBusy ? "در حال شبیه‌سازی..." : "شبیه‌سازی توازن"}</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Recent Blockchain Rebalance Transfers Log */}
        {transfers.length > 0 && (
          <div className="mt-6 border-t border-slate-800 pt-5">
            <h3 className="text-sm font-bold text-white">
              سوابق محلی شبیه‌سازی توازن — بدون تراکنش شبکه
            </h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[720px] text-right text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th className="py-2.5 px-3 font-medium">مسیر صرافی</th>
                    <th className="py-2.5 px-3 font-medium">دارایی و مقدار</th>
                    <th className="py-2.5 px-3 font-medium">شبکه / کارمزد</th>
                    <th className="py-2.5 px-3 font-medium">شناسه محلی PAPER</th>
                    <th className="py-2.5 px-3 font-medium">وضعیت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {transfers.map((tr) => (
                    <tr key={tr.id} className="hover:bg-slate-800/20">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5 font-bold text-slate-200">
                          <span>
                            {tr.fromExchange === "wallex" ? "والکس" : "نوبیتکس"}
                          </span>
                          <ArrowLeft className="h-3.5 w-3.5 text-sky-400" />
                          <span>
                            {tr.toExchange === "wallex" ? "والکس" : "نوبیتکس"}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-slate-500">
                          {formatTimeAgoFa(tr.createdAt)}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 font-num font-bold text-white" dir="ltr">
                        {tr.asset === "IRT"
                          ? `${formatInt(tr.amount)} IRT`
                          : `${formatCoinAmount(tr.amount)} ${tr.asset}`}
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-num text-sky-300">{tr.network}</div>
                        <div className="font-num text-[11px] text-amber-300" dir="ltr">
                          کارمزد: {formatInt(tr.networkFeeIrt)} ت
                        </div>
                      </td>

                      <td className="py-2.5 px-3 font-num text-slate-400" dir="ltr">
                        {tr.txRef.startsWith("PAPER-SIM-") ? tr.txRef : `PAPER-DEMO-${tr.txRef}`}
                      </td>

                      <td className="py-2.5 px-3">
                        {tr.status === "IN_TRANSIT" || tr.status === "SIMULATED_PENDING" ? (
                          <div className="flex items-center gap-2">
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-300">
                              <Clock className="h-3 w-3" />
                              شبیه‌سازی در انتظار
                            </span>
                            <button
                              type="button"
                              disabled={settlingTransferId === tr.id || tr.mode === "LIVE"}
                              onClick={() => handleSettleTransfer(tr.id)}
                              className="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/30"
                            >
                              تکمیل شبیه‌سازی
                            </button>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            شبیه‌سازی‌شده
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* SECTION 2: Per-Coin Strategy & Auto-Bot Whitelist Rules */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-400">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">
                قوانین اختصاصی رمزارزها برای اسکنر و ربات خودکار
              </h2>
              <p className="text-xs text-slate-400">
                تعیین سرمایه از کمترین حد ({formatInt(MIN_EXCHANGE_CAPITAL_IRT)} تومان به بالا)، پین در نقشه حرارتی و مجوز ربات خودکار
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={async () => {
              await fetch("/api/config", {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  syncCoinCapitalsToGlobal: !syncCoinCapitalsToGlobal,
                }),
              });
              await onRefresh();
              onShowToast(
                !syncCoinCapitalsToGlobal
                  ? "همگام‌سازی یکپارچه سرمایه با نوار بالا برای تمام رمزارزها فعال شد."
                  : "حالت سرمایه اختصاصی هر رمزارز فعال شد."
              );
            }}
            className={`rounded-xl border px-3 py-2 text-xs font-bold transition ${
              syncCoinCapitalsToGlobal
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                : "border-amber-500/40 bg-amber-500/15 text-amber-300"
            }`}
          >
            {syncCoinCapitalsToGlobal
              ? "✓ پیروی همه ارزها از سرمایه نوار بالا (فعال)"
              : "سرمایه اختصاصی هر رمزارز (فعال)"}
          </button>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[820px] text-right text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-3 px-2.5 font-medium">پین ★</th>
                <th className="py-3 px-2.5 font-medium">رمزارز</th>
                <th className="py-3 px-2.5 font-medium">وضعیت اسکن</th>
                <th className="py-3 px-2.5 font-medium">مجوز ربات خودکار</th>
                <th className="py-3 px-2.5 font-medium">سرمایه اختصاصی</th>
                <th className="py-3 px-2.5 font-medium">حداقل سود اختصاصی</th>
                <th className="py-3 px-2.5 font-medium">شبکه پیش‌فرض</th>
                <th className="py-3 px-2.5 font-medium">ویرایش</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {coinRules.map((rule) => {
                const isEditing = editingCoin === rule.coin;
                const busy = savingCoin === rule.coin;
                return (
                  <tr key={rule.coin} className="hover:bg-slate-800/25">
                    <td className="py-3 px-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQuickToggleRule(rule, "isPinned")}
                        className={`p-1 transition ${
                          rule.isPinned
                            ? "text-amber-400"
                            : "text-slate-600 hover:text-slate-300"
                        }`}
                      >
                        <Star
                          className="h-4 w-4"
                          fill={rule.isPinned ? "currentColor" : "none"}
                        />
                      </button>
                    </td>

                    <td className="py-3 px-2.5">
                      <span className="font-num font-bold text-white">
                        {rule.coin}
                      </span>{" "}
                      <span className="text-slate-400">({rule.nameFa})</span>
                    </td>

                    <td className="py-3 px-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleQuickToggleRule(rule, "isEnabled")}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          rule.isEnabled
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : "border-slate-700 bg-slate-800 text-slate-400"
                        }`}
                      >
                        <Power className="h-3 w-3" />
                        <span>{rule.isEnabled ? "فعال" : "غیرفعال"}</span>
                      </button>
                    </td>

                    <td className="py-3 px-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          handleQuickToggleRule(rule, "autoBotAllowed")
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          rule.autoBotAllowed
                            ? "border-sky-500/40 bg-sky-500/15 text-sky-300"
                            : "border-slate-700 bg-slate-800 text-slate-400"
                        }`}
                      >
                        <Bot className="h-3 w-3" />
                        <span>
                          {rule.autoBotAllowed ? "مجاز برای ربات" : "فقط دستی"}
                        </span>
                      </button>
                    </td>

                    <td className="py-3 px-2.5">
                      {isEditing ? (
                        <input
                          type="number"
                          step="50000"
                          min={0}
                          dir="ltr"
                          value={editCapIrt}
                          onChange={(e) => setEditCapIrt(Number(e.target.value))}
                          placeholder="0 = پیش‌فرض کل"
                          className="font-num w-32 rounded border border-sky-500 bg-[#070B14] px-2 py-1 text-white"
                        />
                      ) : (
                        <span className="font-num text-slate-200" dir="ltr">
                          {!syncCoinCapitalsToGlobal &&
                          rule.customCapitalIrt >= MIN_EXCHANGE_CAPITAL_IRT
                            ? `${formatCompactIrt(rule.customCapitalIrt)} ت`
                            : "همگام با نوار بالا"}
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-2.5">
                      {isEditing ? (
                        <input
                          type="number"
                          step="0.02"
                          dir="ltr"
                          value={editMinPct}
                          onChange={(e) => setEditMinPct(Number(e.target.value))}
                          placeholder="0 = پیش‌فرض کل"
                          className="font-num w-24 rounded border border-sky-500 bg-[#070B14] px-2 py-1 text-white"
                        />
                      ) : (
                        <span className="font-num text-emerald-300" dir="ltr">
                          {rule.minProfitOverridePct > 0
                            ? `+${rule.minProfitOverridePct}%`
                            : "پیش‌فرض سراسری"}
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-2.5 font-num text-slate-400" dir="ltr">
                      {rule.preferredNetwork} ({rule.transferMinutes}m)
                    </td>

                    <td className="py-3 px-2.5">
                      {isEditing ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleSaveCoinCustomParams(rule.coin)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 font-bold text-slate-950"
                        >
                          <Save className="h-3 w-3" />
                          <span>ذخیره</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCoin(rule.coin);
                            setEditCapIrt(rule.customCapitalIrt);
                            setEditMinPct(rule.minProfitOverridePct);
                          }}
                          className="text-sky-400 hover:underline"
                        >
                          تنظیم سرمایه/حد سود
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
