"use client";

import React, { useState, useMemo } from "react";
import {
  TrendingUp,
  Send,
  Copy,
  Check,
  CheckCircle2,
  AlertTriangle,
  Filter,
  Download,
} from "lucide-react";
import { ArbixExecutionRow } from "@/db/schema";
import { StrategyPerformanceItem } from "@/lib/workspace-data";
import {
  buildArbixTelegramReport,
  formatInt,
  formatSignedInt,
  formatSignedPct,
  formatTimeAgoFa,
} from "@/lib/format";

interface ExecutionJournalPanelProps {
  executions: ArbixExecutionRow[];
  strategyBreakdown: StrategyPerformanceItem[];
  onRefresh: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export function ExecutionJournalPanel({
  executions,
  strategyBreakdown,
  onRefresh,
  onShowToast,
}: ExecutionJournalPanelProps) {
  const [filterType, setFilterType] = useState<string>("all");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [resendingId, setResendingId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    if (filterType === "all") return executions;
    return executions.filter((e) => e.strategyType === filterType);
  }, [executions, filterType]);

  // Chronological cumulative Toman PnL curve
  const chartPoints = useMemo(() => {
    const ascList = [...executions].sort(
      (a, b) =>
        new Date(a.executedAt).getTime() - new Date(b.executedAt).getTime()
    );
    let cum = 0;
    const pts = [{ idx: 0, val: 0, label: "شروع" }];
    ascList.forEach((row, i) => {
      cum += row.netProfitIrt;
      pts.push({ idx: i + 1, val: Math.round(cum), label: row.coin });
    });
    return pts;
  }, [executions]);

  const svgW = 760;
  const svgH = 180;
  const padX = 24;
  const padY = 20;
  const minV = Math.min(0, ...chartPoints.map((p) => p.val));
  const maxV = Math.max(50_000, ...chartPoints.map((p) => p.val));
  const span = Math.max(1, maxV - minV);

  const coords = chartPoints.map((p, i) => {
    const x =
      chartPoints.length <= 1
        ? padX
        : padX + (i / (chartPoints.length - 1)) * (svgW - padX * 2);
    const y = svgH - padY - ((p.val - minV) / span) * (svgH - padY * 2);
    return { ...p, x, y };
  });

  const polyline = coords
    .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
    .join(" ");
  const area =
    coords.length > 1
      ? `M ${coords[0].x.toFixed(1)} ${(svgH - padY).toFixed(1)} ` +
        coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ") +
        ` L ${coords[coords.length - 1].x.toFixed(1)} ${(svgH - padY).toFixed(1)} Z`
      : "";

  const totalNetIrt = chartPoints[chartPoints.length - 1]?.val ?? 0;

  async function handleCopyReport(row: ArbixExecutionRow) {
    const text = buildArbixTelegramReport({
      mode: row.mode,
      strategyLabel: row.strategyLabel,
      path: row.path,
      capitalIrt: row.capitalIrt,
      netProfitIrt: row.netProfitIrt,
      netProfitPct: row.netProfitPct,
      totalFeeIrt: row.totalFeeIrt,
      slippageIrt: row.slippageIrt,
      executionMs: row.executionMs,
      status: row.status,
    });
    await navigator.clipboard.writeText(text);
    setCopiedId(row.id);
    setTimeout(() => setCopiedId((prev) => (prev === row.id ? null : prev)), 2000);
    onShowToast("گزارش تلگرام در کلیپ‌بورد کپی شد.");
  }

  async function handleResendTelegram(row: ArbixExecutionRow) {
    setResendingId(row.id);
    try {
      const res = await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "send_execution_report",
          executionId: row.id,
        }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        await onRefresh();
        onShowToast(
          json.deliveryStatus === "SENT"
            ? "گزارش به چت تلگرام ارسال شد."
            : "گزارش در فید زنده تلگرام ثبت گردید."
        );
      }
    } finally {
      setResendingId(null);
    }
  }

  function handleExportCsv() {
    const headers = [
      "ID",
      "Mode",
      "Strategy",
      "Path",
      "Coin",
      "Capital_IRT",
      "Gross_Profit_IRT",
      "Total_Fee_IRT",
      "Slippage_IRT",
      "Net_Profit_IRT",
      "Net_Profit_Pct",
      "Execution_Ms",
      "Status",
      "Executed_At",
    ];
    const rows = filtered.map((r) => [
      r.id,
      r.mode,
      `"${r.strategyLabel}"`,
      `"${r.path}"`,
      r.coin,
      Math.round(r.capitalIrt),
      Math.round(r.grossProfitIrt),
      Math.round(r.totalFeeIrt),
      Math.round(r.slippageIrt),
      Math.round(r.netProfitIrt),
      r.netProfitPct,
      r.executionMs,
      r.status,
      new Date(r.executedAt).toISOString(),
    ]);
    const csvContent =
      "\uFEFF" +
      [headers.join(","), ...rows.map((line) => line.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `arbix-pro-executions-${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    onShowToast("فایل CSV سوابق اجرا و شبیه‌سازی دانلود شد.");
  }

  return (
    <div className="space-y-6">
      {/* 3-Engine Strategy Breakdown Cards */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {strategyBreakdown.map((item) => (
          <div
            key={item.strategyType}
            className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-white">{item.label}</span>
              <span className="font-num rounded bg-slate-800 px-2 py-0.5 text-slate-300">
                {item.count} رکورد
              </span>
            </div>
            <div
              className={`font-num mt-2.5 text-xl font-extrabold ${
                item.netProfitIrt >= 0 ? "text-emerald-400" : "text-rose-400"
              }`}
              dir="ltr"
            >
              {formatSignedInt(item.netProfitIrt)} تومان
            </div>
            <div className="mt-1.5 text-[11px] text-slate-400">
              میانگین زمان محاسباتی ثبت‌شده:{" "}
              <strong className="font-num text-slate-200">
                {item.avgMs || 285}ms
              </strong>
            </div>
          </div>
        ))}
      </div>

      {/* Cumulative Toman Profit Curve */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-400">
              <TrendingUp className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                جمع محاسباتی سود/زیان ثبت‌شده — Arbix Pro
              </h3>
              <p className="text-xs text-slate-400">
                برآورد برنامه پس از کارمزد و اسلیپیج؛ نتایج PAPER شبیه‌سازی‌اند و سود واقعی صرافی نیستند.
              </p>
            </div>
          </div>

          <div className="text-left">
            <div
              className="font-num text-2xl font-extrabold text-emerald-400"
              dir="ltr"
            >
              {formatSignedInt(totalNetIrt)} تومان
            </div>
            <div className="text-xs text-slate-400">
              مجموع محاسباتی {executions.length} رکورد
            </div>
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-xl border border-slate-800 bg-[#070B14] p-3">
          <svg
            viewBox={`0 0 ${svgW} ${svgH}`}
            className="h-44 w-full overflow-visible"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="arbixEquityGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            {[0.25, 0.5, 0.75].map((r, idx) => (
              <line
                key={idx}
                x1={padX}
                y1={padY + r * (svgH - padY * 2)}
                x2={svgW - padX}
                y2={padY + r * (svgH - padY * 2)}
                stroke="rgba(148,163,184,0.1)"
                strokeDasharray="4 4"
              />
            ))}
            {area && <path d={area} fill="url(#arbixEquityGrad)" />}
            {coords.length > 1 && (
              <polyline
                fill="none"
                stroke="#10B981"
                strokeWidth="2.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                points={polyline}
              />
            )}
            {coords.map((c) => (
              <circle
                key={c.idx}
                cx={c.x}
                cy={c.y}
                r={c.idx === coords.length - 1 ? 4.5 : 3}
                fill={c.idx === coords.length - 1 ? "#34D399" : "#070B14"}
                stroke="#10B981"
                strokeWidth="2"
              />
            ))}
          </svg>
        </div>
      </div>

      {/* Execution History Table */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Filter className="h-4 w-4 text-sky-400" />
              <h3 className="text-base font-bold text-white">
                لاگ کامل اجراهای آربیتراژ
              </h3>
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <Download className="h-3.5 w-3.5" />
              <span>خروجی اکسل (CSV)</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "all", label: "همه اجراها" },
              { id: "triangular_wallex", label: "مثلثی (والکس)" },
              { id: "triangular_nobitex", label: "مثلثی (نوبیتکس)" },
              { id: "twoway", label: "دوطرفه (والکس ↔ نوبیتکس)" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                  filterType === tab.id
                    ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                    : "border-slate-800 bg-[#070B14] text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[920px] text-right text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-3 px-3 font-medium">حالت / استراتژی</th>
                <th className="py-3 px-3 font-medium">مسیر اجرا</th>
                <th className="py-3 px-3 font-medium">سرمایه درگیر</th>
                <th className="py-3 px-3 font-medium">کارمزد | اسلیپیج</th>
                <th className="py-3 px-3 font-medium">سود/زیان خالص</th>
                <th className="py-3 px-3 font-medium">زمان اجرا / وضعیت</th>
                <th className="py-3 px-3 font-medium">تلگرام</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filtered.map((row) => (
                <tr key={row.id} className="hover:bg-slate-800/25">
                  <td className="py-3.5 px-3">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          row.mode === "LIVE"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/20 text-amber-300"
                        }`}
                      >
                        {row.mode === "LIVE" ? "⚠️ LIVE · تأییدنشده" : "🟡 PAPER"}
                      </span>
                      <span className="font-bold text-white">
                        {row.strategyLabel}
                      </span>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">
                      {formatTimeAgoFa(row.executedAt)}
                    </div>
                  </td>

                  <td className="py-3.5 px-3">
                    <span
                      className="font-num font-bold text-sky-300"
                      dir="ltr"
                    >
                      {row.path}
                    </span>
                    {(() => {
                      try {
                        const ids = JSON.parse(row.exchangeOrderIdsJson || "[]");
                        if (Array.isArray(ids) && ids.length > 0) {
                          return (
                            <div
                              className="font-num mt-0.5 text-[10px] text-slate-500"
                              dir="ltr"
                            >
                              OID: {ids.slice(0, 2).join(" | ")}
                            </div>
                          );
                        }
                      } catch {
                        // ignore
                      }
                      return null;
                    })()}
                  </td>

                  <td className="py-3.5 px-3">
                    <span className="font-num font-semibold text-slate-200" dir="ltr">
                      {formatInt(row.capitalIrt)} تومان
                    </span>
                  </td>

                  <td className="py-3.5 px-3">
                    <div className="font-num text-amber-300" dir="ltr">
                      کارمزد: {formatInt(row.totalFeeIrt)} ت
                    </div>
                    <div className="font-num mt-0.5 text-[11px] text-slate-400" dir="ltr">
                      اسلیپیج: {formatInt(row.slippageIrt)} ت
                    </div>
                  </td>

                  <td className="py-3.5 px-3">
                    <div
                      className={`font-num text-sm font-extrabold ${
                        row.netProfitIrt >= 0
                          ? "text-emerald-400"
                          : "text-rose-400"
                      }`}
                      dir="ltr"
                    >
                      {formatSignedInt(row.netProfitIrt)} تومان
                    </div>
                    <div
                      className={`font-num text-[11px] ${
                        row.netProfitIrt >= 0
                          ? "text-emerald-300"
                          : "text-rose-300"
                      }`}
                      dir="ltr"
                    >
                      ({formatSignedPct(row.netProfitPct)})
                    </div>
                  </td>

                  <td className="py-3.5 px-3">
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-num text-[11px] font-bold ${row.mode === "LIVE" ? "border-rose-500/30 bg-rose-500/10 text-rose-300" : "border-amber-500/30 bg-amber-500/10 text-amber-300"}`}>
                        {row.mode === "LIVE" ? (
                          <AlertTriangle className="h-3 w-3" />
                        ) : (
                          <CheckCircle2 className="h-3 w-3" />
                        )}
                        {row.mode === "LIVE"
                          ? row.status === "LIVE_VERIFIED" ? "LIVE_VERIFIED" : "UNVERIFIED"
                          : row.status === "FILLED" ? "SIMULATED (legacy)" : row.status}
                      </span>
                      <span className="font-num text-slate-400" dir="ltr">
                        {row.executionMs}ms
                      </span>
                    </div>
                  </td>

                  <td className="py-3.5 px-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleCopyReport(row)}
                        title="کپی گزارش استاندارد تلگرام"
                        className="rounded-lg border border-slate-700 bg-slate-800/70 p-1.5 text-slate-300 transition hover:border-sky-500/50 hover:text-sky-300"
                      >
                        {copiedId === row.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={resendingId === row.id}
                        onClick={() => handleResendTelegram(row)}
                        title="ارسال مجدد به ربات تلگرام"
                        className="flex items-center gap-1 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-1.5 text-[11px] font-bold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
                      >
                        <Send className="h-3 w-3" />
                        <span>{resendingId === row.id ? "..." : "ارسال"}</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
