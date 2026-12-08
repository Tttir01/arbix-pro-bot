"use client";

import React, { useState } from "react";
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
} from "lucide-react";

interface SubsystemHealth {
  key: string;
  titleFa: string;
  status: "OK" | "WARN" | "ERROR";
  latencyMs: number;
  detailFa: string;
}

interface SystemHealthAndBrowserRelayProps {
  onShowToast: (msg: string) => void;
}

export function SystemHealthAndBrowserRelay({
  onShowToast,
}: SystemHealthAndBrowserRelayProps) {
  const [runningDiag, setRunningDiag] = useState<boolean>(false);
  const [diagChecks, setDiagChecks] = useState<SubsystemHealth[] | null>(null);

  async function handleRunDiagnostics() {
    setRunningDiag(true);
    try {
      const res = await fetch("/api/diagnostics", { cache: "no-store" });
      const json = await res.json();
      if (res.ok && json.ok) {
        setDiagChecks(json.checks);
        onShowToast("بررسی سلامت ۵ زیرسیستم Arbix Pro تکمیل شد.");
      }
    } finally {
      setRunningDiag(false);
    }
  }

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-400">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-white sm:text-base">
              پایش سلامت سیستم — اجرای LIVE غیرفعال
            </h3>
            <p className="text-xs text-slate-400">
              عیب‌یابی دستی به دیتابیس و endpointهای عمومی read-only درخواست می‌فرستد؛ هیچ سفارش یا تراکنش LIVE انجام نمی‌دهد.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={runningDiag}
            onClick={handleRunDiagnostics}
            className="flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-extrabold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${runningDiag ? "animate-spin" : ""}`}
            />
            <span>اجرای عیب‌یاب read-only</span>
          </button>
        </div>
      </div>

      {diagChecks && (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {diagChecks.map((chk) => (
            <div
              key={chk.key}
              className="rounded-xl border border-slate-800 bg-[#070B14] p-3 text-xs"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold text-white">{chk.titleFa}</span>
                {chk.status === "OK" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : chk.status === "WARN" ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                )}
              </div>
              <div className="font-num mt-1 text-[11px] text-sky-300" dir="ltr">
                {chk.latencyMs}ms • {chk.status}
              </div>
              <p className="mt-1.5 leading-5 text-[11px] text-slate-400">
                {chk.detailFa}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
