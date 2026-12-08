"use client";

import React, { useState } from "react";
import { Flame, Star, ChevronDown, ChevronUp } from "lucide-react";
import { SpreadHeatmapRow } from "@/lib/arbitrage-engine";
import { formatSignedPct } from "@/lib/format";

interface SpreadHeatmapStripProps {
  rows: SpreadHeatmapRow[];
  onSelectOpportunityId: (oppId: string) => void;
}

function getCellClass(netPct: number | null): string {
  if (netPct === null) {
    return "border-slate-800/70 bg-[#070B14]/60 text-slate-600 cursor-default";
  }
  if (netPct >= 0.35) {
    return "border-emerald-500/60 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 cursor-pointer shadow-sm shadow-emerald-500/10";
  }
  if (netPct > 0) {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 cursor-pointer";
  }
  if (netPct > -0.18) {
    return "border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/15 cursor-pointer";
  }
  return "border-slate-800 bg-[#090F1C] text-rose-400/80 hover:border-slate-700 cursor-pointer";
}

export function SpreadHeatmapStrip({
  rows,
  onSelectOpportunityId,
}: SpreadHeatmapStripProps) {
  const [expanded, setExpanded] = useState(true);

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Flame className="h-4 w-4 text-emerald-400" />
          <h3 className="text-xs font-extrabold text-white sm:text-sm">
            نقشه حرارتی سود خالص لحظه‌ای (۳ موتور هم‌زمان)
          </h3>
          <span className="hidden text-[11px] text-slate-400 sm:inline">
            • روی هر خانه کلیک کنید تا جزئیات عمق بازار و پیش‌نمایش شبیه‌سازی PAPER را ببینید؛ سفارش واقعی قفل است
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#070B14] px-2.5 py-1 text-[11px] text-slate-300 hover:text-white"
        >
          <span>{expanded ? "بستن" : "نمایش"}</span>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="mt-3 overflow-x-auto">
          <div className="grid min-w-[680px] grid-cols-9 gap-2 text-center text-[11px]">
            {rows.slice(0, 9).map((row) => (
              <div
                key={row.coin}
                className="rounded-xl border border-slate-800/90 bg-[#070B14] p-2"
              >
                <div className="mb-1.5 flex items-center justify-center gap-1 font-num text-xs font-extrabold text-white">
                  {row.isPinned && (
                    <Star
                      className="h-3 w-3 text-amber-400"
                      fill="currentColor"
                    />
                  )}
                  <span>{row.coin}</span>
                </div>

                <div className="space-y-1">
                  {/* Wallex Tri Cell */}
                  <button
                    type="button"
                    disabled={!row.wallexTri.opportunityId}
                    onClick={() =>
                      row.wallexTri.opportunityId &&
                      onSelectOpportunityId(row.wallexTri.opportunityId)
                    }
                    title="مثلثی والکس"
                    className={`flex w-full items-center justify-between rounded border px-1.5 py-1 transition ${getCellClass(
                      row.wallexTri.netProfitPct
                    )}`}
                  >
                    <span className="text-[9.5px] opacity-80">والکس</span>
                    <span className="font-num font-bold" dir="ltr">
                      {row.wallexTri.netProfitPct !== null
                        ? formatSignedPct(row.wallexTri.netProfitPct)
                        : "—"}
                    </span>
                  </button>

                  {/* Nobitex Tri Cell */}
                  <button
                    type="button"
                    disabled={!row.nobitexTri.opportunityId}
                    onClick={() =>
                      row.nobitexTri.opportunityId &&
                      onSelectOpportunityId(row.nobitexTri.opportunityId)
                    }
                    title="مثلثی نوبیتکس"
                    className={`flex w-full items-center justify-between rounded border px-1.5 py-1 transition ${getCellClass(
                      row.nobitexTri.netProfitPct
                    )}`}
                  >
                    <span className="text-[9.5px] opacity-80">نوبیتکس</span>
                    <span className="font-num font-bold" dir="ltr">
                      {row.nobitexTri.netProfitPct !== null
                        ? formatSignedPct(row.nobitexTri.netProfitPct)
                        : "—"}
                    </span>
                  </button>

                  {/* Two-Way Cell */}
                  <button
                    type="button"
                    disabled={!row.twoWay.opportunityId}
                    onClick={() =>
                      row.twoWay.opportunityId &&
                      onSelectOpportunityId(row.twoWay.opportunityId)
                    }
                    title="دوطرفه والکس ↔ نوبیتکس"
                    className={`flex w-full items-center justify-between rounded border px-1.5 py-1 transition ${getCellClass(
                      row.twoWay.netProfitPct
                    )}`}
                  >
                    <span className="text-[9.5px] opacity-80">دوطرفه</span>
                    <span className="font-num font-bold" dir="ltr">
                      {row.twoWay.netProfitPct !== null
                        ? formatSignedPct(row.twoWay.netProfitPct)
                        : "—"}
                    </span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
