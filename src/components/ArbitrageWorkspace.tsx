"use client";

import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import {
  GitMerge,
  ArrowLeftRight,
  Send,
  Zap,
  RefreshCw,
  Bot,
  LineChart,
  Settings2,
  CheckCircle2,
  Clock,
  TrendingUp,
  Wallet,
  Play,
  Pause,
  Search,
  Eye,
  ShieldAlert,
  FlaskConical,
  Unlock,
  Scale,
  Lock,
  Radio,
  BookOpen,
  Smartphone,
  LogOut,
} from "lucide-react";
import { ArbixWorkspacePayload } from "@/lib/workspace-data";
import { ArbixOpportunity } from "@/lib/arbitrage-engine";
import {
  CAPITAL_PRESETS_IRT,
  formatCoinPriceUsdt,
  formatCompactIrt,
  formatInt,
  formatSignedInt,
  formatSignedPct,
  MIN_EXCHANGE_CAPITAL_IRT,
} from "@/lib/format";
import { TelegramFeedPanel } from "./TelegramFeedPanel";
import { TelegramVaultModal } from "./TelegramVaultModal";
import { IranBridgeModal } from "./IranBridgeModal";
import { SystemHealthAndBrowserRelay } from "./SystemHealthAndBrowserRelay";
import { ExecutionPreviewModal } from "./ExecutionPreviewModal";
import { ExecutionJournalPanel } from "./ExecutionJournalPanel";
import { WalletsAndConfigPanel } from "./WalletsAndConfigPanel";
import { BacktestAndSimulatorPanel } from "./BacktestAndSimulatorPanel";
import { RebalanceAndCoinRulesPanel } from "./RebalanceAndCoinRulesPanel";
import { SpreadHeatmapStrip } from "./SpreadHeatmapStrip";
import { UserGuidePanel } from "./UserGuidePanel";
import { MobileQuickWizard } from "./MobileQuickWizard";

interface ArbitrageWorkspaceProps {
  initialData: ArbixWorkspacePayload;
}

type MainTab =
  | "mobile_setup"
  | "triangular"
  | "twoway"
  | "telegram"
  | "rebalance"
  | "backtest"
  | "journal"
  | "settings"
  | "guide";

export function ArbitrageWorkspace({ initialData }: ArbitrageWorkspaceProps) {
  const router = useRouter();
  const [data, setData] = useState<ArbixWorkspacePayload>(initialData);
  const [activeTab, setActiveTab] = useState<MainTab>("mobile_setup");

  // Capital & Auto-Refresh
  const [capitalIrt, setCapitalIrt] = useState<number>(
    initialData.config.defaultCapitalIrt || 100_000
  );
  const [customCapInput, setCustomCapInput] = useState<string>("");
  const [showVaultModal, setShowVaultModal] = useState<boolean>(false);
  const [showBridgeModal, setShowBridgeModal] = useState<boolean>(false);
  const [autoScan, setAutoScan] = useState<boolean>(true);
  const [isScanning, setIsScanning] = useState<boolean>(false);

  // Triangular Filters
  const [triExchangeFilter, setTriExchangeFilter] = useState<
    "all" | "wallex" | "nobitex"
  >("all");
  const [onlyProfitable, setOnlyProfitable] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Execution states
  const [previewOpportunity, setPreviewOpportunity] =
    useState<ArbixOpportunity | null>(null);
  const [quickExecId, setQuickExecId] = useState<string | null>(null);
  const [switchingMode, setSwitchingMode] = useState<boolean>(false);
  const [togglingBot, setTogglingBot] = useState<boolean>(false);
  const [togglingKill, setTogglingKill] = useState<boolean>(false);
  const [toast, setToast] = useState<string | null>(null);

  const lastAutoExecRef = useRef<number>(0);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 4200);
  }, []);

  const refreshWorkspace = useCallback(async (overrideCap?: number) => {
    setIsScanning(true);
    try {
      const query =
        overrideCap && overrideCap >= MIN_EXCHANGE_CAPITAL_IRT
          ? `?capitalIrt=${Math.round(overrideCap)}`
          : "";
      const res = await fetch(`/api/scanner${query}`, {
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.ok) {
        setData({
          config: json.config,
          snapshot: json.snapshot,
          balances: json.balances,
          coinRules: json.coinRules,
          transfers: json.transfers,
          skewRecommendations: json.skewRecommendations,
          executions: json.executions,
          telegramFeed: json.telegramFeed,
          summary: json.summary,
        });
        if (!overrideCap && json.config?.defaultCapitalIrt) {
          setCapitalIrt(json.config.defaultCapitalIrt);
        }
      }
    } catch {
      // Keep last state smoothly
    } finally {
      setIsScanning(false);
    }
  }, []);

  // Periodic live scan
  useEffect(() => {
    if (!autoScan) return;
    const timer = setInterval(() => {
      refreshWorkspace();
    }, 5000);
    return () => clearInterval(timer);
  }, [autoScan, refreshWorkspace]);

  // Quick 1-click execute helper
  const executeOpportunityNow = useCallback(
    async (opp: ArbixOpportunity, silentAuto = false) => {
      setQuickExecId(opp.id);
      try {
        const res = await fetch("/api/execute", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            strategyType: opp.strategyType,
            strategyLabel: opp.strategyLabel,
            path: opp.path,
            coin: opp.coin,
            exchangePrimary: opp.exchangePrimary,
            exchangeSecondary: opp.exchangeSecondary,
            capitalIrt: opp.capitalIrt,
            grossProfitIrt: opp.grossProfitIrt,
            totalFeeIrt: opp.totalFeeIrt,
            slippageIrt: opp.slippageIrt,
            netProfitIrt: opp.netProfitIrt,
            estimatedExecutionMs: opp.estimatedExecutionMs,
            status: "FILLED",
            legs: opp.legs,
          }),
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          if (!silentAuto) {
            showToast(json.error || "خطا در اجرای سفارش آربیتراژ");
          }
          return;
        }
        await refreshWorkspace();
        showToast(
          `${silentAuto ? "🤖 ربات خودکار: " : "✅ اجرا شد: "}${opp.strategyLabel} (${
            opp.coin
          }) | سود خالص: ${formatSignedInt(opp.netProfitIrt)} تومان (FILLED)`
        );
      } finally {
        setQuickExecId(null);
      }
    },
    [refreshWorkspace, showToast]
  );

  // Auto-Pilot Bot loop when enabled
  useEffect(() => {
    if (!data.config.autoExecuteEnabled || data.config.killSwitchActive) return;
    const now = Date.now();
    const cooldownMs = Math.max(4000, (data.config.cooldownSeconds || 12) * 1000);
    if (now - lastAutoExecRef.current < cooldownMs) return;

    const candidates = [
      ...data.snapshot.triangularOpportunities,
      ...data.snapshot.twoWayOpportunities,
    ]
      .filter(
        (o) =>
          o.autoBotAllowed &&
          o.meetsExchangeMinOrder &&
          o.netProfitPct >= o.effectiveMinProfitPct &&
          o.slippagePct <= data.config.maxSlippagePct &&
          o.netProfitIrt > 0
      )
      .sort((a, b) => b.netProfitIrt - a.netProfitIrt);

    const best = candidates[0];
    if (best) {
      lastAutoExecRef.current = now;
      // Defer the action out of the effect body; execution updates UI state.
      const timer = window.setTimeout(() => {
        void executeOpportunityNow(best, true);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [
    data.config.autoExecuteEnabled,
    data.config.killSwitchActive,
    data.config.cooldownSeconds,
    data.config.minNetProfitPct,
    data.config.maxSlippagePct,
    data.snapshot.timestamp,
    data.snapshot.triangularOpportunities,
    data.snapshot.twoWayOpportunities,
    executeOpportunityNow,
  ]);

  async function handleSwitchMode(targetMode: "PAPER" | "LIVE") {
    if (targetMode === data.config.tradingMode) return;
    setSwitchingMode(true);
    try {
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tradingMode: targetMode }),
      });
      if (res.ok) {
        await refreshWorkspace();
        showToast(
          targetMode === "LIVE"
            ? "حالت سامانه به 🟢 معامله واقعی (LIVE) تغییر یافت."
            : "حالت سامانه به 🟡 معامله کاغذی (PAPER) تغییر یافت."
        );
      }
    } finally {
      setSwitchingMode(false);
    }
  }

  async function handleToggleAutoBot() {
    if (data.config.killSwitchActive) {
      showToast(
        "سپر توقف اضطراری (Kill-Switch) فعال است! ابتدا قفل ایمنی را باز کنید."
      );
      return;
    }
    setTogglingBot(true);
    try {
      const nextState = !data.config.autoExecuteEnabled;
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ autoExecuteEnabled: nextState }),
      });
      if (res.ok) {
        await refreshWorkspace();
        showToast(
          nextState
            ? "🤖 ربات اجرای خودکار Arbix Pro فعال شد."
            : "ربات اجرای خودکار متوقف شد."
        );
      }
    } finally {
      setTogglingBot(false);
    }
  }

  async function handleToggleKillSwitch() {
    setTogglingKill(true);
    try {
      const nextKill = !data.config.killSwitchActive;
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ killSwitchActive: nextKill }),
      });
      if (res.ok) {
        await refreshWorkspace();
        showToast(
          nextKill
            ? "🚨 کلید توقف اضطراری فعال شد! تمامی سفارشات جدید قفل شدند."
            : "🟢 قفل توقف اضطراری باز شد. سامانه آماده به کار است."
        );
      }
    } finally {
      setTogglingKill(false);
    }
  }

  async function handleSelectCapitalPreset(newCap: number) {
    const clamped = Math.max(MIN_EXCHANGE_CAPITAL_IRT, Math.round(newCap));
    setCapitalIrt(clamped);
    await fetch("/api/config", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        defaultCapitalIrt: clamped,
        syncCoinCapitalsToGlobal: true,
      }),
    });
    await refreshWorkspace(clamped);
    showToast(
      `سرمایه هر پله روی ${formatInt(clamped)} تومان تنظیم و روی تمام رمزارزها اعمال شد.`
    );
  }

  async function handleApplyCustomCapital(e: React.FormEvent) {
    e.preventDefault();
    const rawNum = Math.round(Number(customCapInput.replace(/,/g, "")));
    if (!Number.isFinite(rawNum) || rawNum < MIN_EXCHANGE_CAPITAL_IRT) {
      showToast(
        `کمترین سرمایه مجاز صرافی ${formatInt(MIN_EXCHANGE_CAPITAL_IRT)} تومان است.`
      );
      return;
    }
    setCustomCapInput("");
    await handleSelectCapitalPreset(rawNum);
  }

  const filteredTriangular = useMemo(() => {
    return data.snapshot.triangularOpportunities.filter((opp) => {
      if (
        triExchangeFilter !== "all" &&
        opp.exchangePrimary !== triExchangeFilter
      ) {
        return false;
      }
      if (onlyProfitable && opp.netProfitIrt <= 0) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const text =
          `${opp.coin} ${opp.coinNameFa} ${opp.path} ${opp.strategyLabel}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [
    data.snapshot.triangularOpportunities,
    triExchangeFilter,
    onlyProfitable,
    searchQuery,
  ]);

  const filteredTwoWay = useMemo(() => {
    return data.snapshot.twoWayOpportunities.filter((opp) => {
      if (onlyProfitable && opp.netProfitIrt <= 0) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const text =
          `${opp.coin} ${opp.coinNameFa} ${opp.path} ${opp.strategyLabel}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [data.snapshot.twoWayOpportunities, onlyProfitable, searchQuery]);

  const topBestOpportunity = useMemo(() => {
    const all = [
      ...data.snapshot.triangularOpportunities,
      ...data.snapshot.twoWayOpportunities,
    ].sort((a, b) => b.netProfitIrt - a.netProfitIrt);
    return all[0];
  }, [
    data.snapshot.triangularOpportunities,
    data.snapshot.twoWayOpportunities,
  ]);

  return (
    <div className="min-h-screen pb-14">
      {/* Floating Toast */}
      {toast && (
        <div className="fixed bottom-5 left-5 z-50 flex max-w-md items-center gap-2.5 rounded-xl border border-emerald-500/50 bg-[#0D1626]/95 px-4 py-3 text-xs font-bold text-emerald-300 shadow-2xl backdrop-blur">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{toast}</span>
        </div>
      )}

      {/* Top Sticky Command Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#060A12]/92 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1460px] flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          {/* Brand Identity */}
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-500/25 to-sky-500/15 text-emerald-400 shadow-lg shadow-emerald-500/10">
              <GitMerge className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-lg font-extrabold tracking-tight text-white">
                  Arbix Pro
                </h1>
                <span className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-bold text-sky-300">
                  والکس ↔ نوبیتکس
                </span>
                <button
                  type="button"
                  onClick={() => setShowVaultModal(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300 transition hover:bg-emerald-500/25"
                  title="گاوصندوق امن تنظیم و حفاظت از Chat ID تلگرام"
                >
                  <Lock className="h-3 w-3" />
                  <span>
                    {data.config.hasTelegramChatId
                      ? `تلگرام محفوظ (${data.config.telegramChatIdMasked})`
                      : "تنظیم امن تلگرام"}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowBridgeModal(true)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-0.5 text-[11px] font-bold transition ${
                    data.snapshot.feedMode === "DIRECT_IR" ||
                    data.config.iranBridgeOnline
                      ? "border-emerald-500/40 bg-emerald-500/20 text-emerald-300"
                      : "border-sky-500/40 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                  }`}
                  title="انتقال و نصب تک‌فرمانی روی سرور ایران (ابرآروان، پارس‌پک، لیارا)"
                >
                  <Radio className="h-3 w-3" />
                  <span>
                    {data.snapshot.feedMode === "DIRECT_IR"
                      ? "🇮🇷 سرور ایران: اتصال مستقیم ✓"
                      : data.config.iranBridgeOnline
                      ? "🇮🇷 پل رایگان ایران: متصل ✓"
                      : "🎁 سرور رایگان و پل ایران"}
                  </span>
                </button>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-400">
                موتور رصد و اجرای آربیتراژ مثلثی و دوطرفه آنی • پینگ والکس:{" "}
                <span className="font-num text-slate-300">
                  {data.snapshot.stats.wallexLatencyMs}ms
                </span>{" "}
                | نوبیتکس:{" "}
                <span className="font-num text-slate-300">
                  {data.snapshot.stats.nobitexLatencyMs}ms
                </span>
              </p>
            </div>
          </div>

          {/* Right Controls: PAPER/LIVE Switcher + Auto-Bot + Scan */}
          <div className="flex flex-wrap items-center gap-2.5">
            {/* PAPER / LIVE Segmented Switch */}
            <div className="flex items-center rounded-xl border border-slate-800 bg-[#0C1322] p-1">
              <button
                type="button"
                disabled={switchingMode}
                onClick={() => handleSwitchMode("PAPER")}
                className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                  data.config.tradingMode === "PAPER"
                    ? "bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                🟡 معامله کاغذی (PAPER)
              </button>
              <button
                type="button"
                disabled={switchingMode}
                onClick={() => handleSwitchMode("LIVE")}
                className={`rounded-lg px-3 py-1.5 text-xs font-extrabold transition ${
                  data.config.tradingMode === "LIVE"
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 shadow"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                🟢 معامله واقعی (LIVE)
              </button>
            </div>

            {/* Auto-Execute Bot Toggle */}
            <button
              type="button"
              disabled={togglingBot}
              onClick={handleToggleAutoBot}
              className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
                data.config.autoExecuteEnabled
                  ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-200 shadow-md shadow-emerald-500/10"
                  : "border-slate-800 bg-[#0C1322] text-slate-300 hover:border-slate-700"
              }`}
            >
              <Bot
                className={`h-4 w-4 ${
                  data.config.autoExecuteEnabled
                    ? "animate-bounce text-emerald-400"
                    : "text-slate-400"
                }`}
              />
              <span>
                {data.config.autoExecuteEnabled
                  ? "ربات خودکار: روشن"
                  : "ربات خودکار: خاموش"}
              </span>
            </button>

            {/* Emergency Kill-Switch Button */}
            <button
              type="button"
              disabled={togglingKill}
              onClick={handleToggleKillSwitch}
              title="کلید توقف اضطراری ریسک (Kill-Switch)"
              className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-extrabold transition ${
                data.config.killSwitchActive
                  ? "border-rose-500 bg-rose-500 text-white shadow-lg shadow-rose-500/30"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
              }`}
            >
              <ShieldAlert className="h-3.5 w-3.5" />
              <span>
                {data.config.killSwitchActive ? "قفل اضطراری فعال" : "Kill-Switch"}
              </span>
            </button>

            {/* Auto-Scan Pause/Resume */}
            <button
              type="button"
              onClick={() => setAutoScan((v) => !v)}
              className="flex items-center gap-1.5 rounded-xl border border-slate-800 bg-[#0C1322] px-3 py-2 text-xs font-semibold text-slate-300 transition hover:border-slate-700"
              title={autoScan ? "توقف اسکن خودکار" : "شروع اسکن خودکار"}
            >
              {autoScan ? (
                <Pause className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Play className="h-3.5 w-3.5 text-amber-400" />
              )}
            </button>

            <button
              type="button"
              disabled={isScanning}
              onClick={() => refreshWorkspace()}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#0C1322] px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-800"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 text-sky-400 ${
                  isScanning ? "animate-spin" : ""
                }`}
              />
              <span>به‌روزرسانی</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                try {
                  await fetch("/api/auth/logout", { method: "POST", cache: "no-store" });
                } finally {
                  router.push("/login");
                }
              }}
              className="flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-[#0C1322] px-3.5 py-2 text-xs font-bold text-slate-300 transition hover:border-rose-500/50 hover:text-rose-300"
              title="خروج امن از حساب مالک"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>خروج</span>
            </button>
          </div>
        </div>

        {/* Sub-bar: Live Tether Spread Wallex vs Nobitex */}
        <div className="border-t border-slate-800/70 bg-[#090F1C]">
          <div className="mx-auto flex max-w-[1460px] flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs sm:px-6">
            <div className="flex flex-wrap items-center gap-5">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                <span className="text-slate-400">تتر والکس (USDT/IRT):</span>
                <span className="font-num font-bold text-sky-300" dir="ltr">
                  {formatInt(data.snapshot.wallexUsdtIrt.last)} ت
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-purple-400" />
                <span className="text-slate-400">تتر نوبیتکس (USDT/IRT):</span>
                <span className="font-num font-bold text-purple-300" dir="ltr">
                  {formatInt(data.snapshot.nobitexUsdtIrt.last)} ت
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-slate-400">اختلاف لحظه‌ای تتر دو صرافی:</span>
                <span
                  className="font-num rounded bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-300"
                  dir="ltr"
                >
                  {formatInt(Math.abs(data.snapshot.usdtDiffToman))} تومان
                </span>
              </div>
            </div>

            {/* Micro-Capital & Custom Capital Bar */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-slate-400">سرمایه درگیر:</span>
              <button
                type="button"
                onClick={() => handleSelectCapitalPreset(MIN_EXCHANGE_CAPITAL_IRT)}
                className={`rounded-lg border px-2 py-0.5 text-[11px] font-extrabold transition ${
                  capitalIrt === MIN_EXCHANGE_CAPITAL_IRT
                    ? "border-emerald-500 bg-emerald-500 text-slate-950 shadow"
                    : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                }`}
                title="تنظیم فوری روی کمترین سرمایه مجاز صرافی (۵۰,۰۰۰ تومان)"
              >
                کمترین (50K)
              </button>

              {CAPITAL_PRESETS_IRT.slice(1).map((cap) => (
                <button
                  key={cap}
                  type="button"
                  onClick={() => handleSelectCapitalPreset(cap)}
                  className={`font-num rounded-lg border px-2 py-0.5 text-[11px] font-bold transition ${
                    capitalIrt === cap
                      ? "border-sky-500/60 bg-sky-500/20 text-sky-300"
                      : "border-slate-800 bg-[#060A12] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {formatCompactIrt(cap)}
                </button>
              ))}

              <form
                onSubmit={handleApplyCustomCapital}
                className="flex items-center gap-1"
              >
                <input
                  type="number"
                  dir="ltr"
                  min={MIN_EXCHANGE_CAPITAL_IRT}
                  step={10_000}
                  value={customCapInput}
                  onChange={(e) => setCustomCapInput(e.target.value)}
                  placeholder={`فعلی: ${formatInt(capitalIrt)} ت`}
                  className="font-num w-32 rounded-lg border border-slate-700/80 bg-[#060A12] px-2 py-0.5 text-[11px] text-white placeholder:text-slate-400 focus:border-emerald-500 focus:outline-none"
                />
                {customCapInput.trim() && (
                  <button
                    type="submit"
                    className="rounded-lg bg-emerald-500 px-2 py-0.5 text-[11px] font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    ثبت
                  </button>
                )}
              </form>

              <button
                type="button"
                onClick={async () => {
                  const nextComp = !data.config.autoCompoundProfits;
                  await fetch("/api/config", {
                    method: "PATCH",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ autoCompoundProfits: nextComp }),
                  });
                  await refreshWorkspace();
                  showToast(
                    nextComp
                      ? "📈 رشد مرکب خودکار سود (Auto-Compound) فعال شد."
                      : "رشد مرکب خودکار متوقف شد."
                  );
                }}
                title="افزودن خودکار سود خالص هر معامله به سرمایه پایه بعدی"
                className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold transition ${
                  data.config.autoCompoundProfits
                    ? "border-amber-500/60 bg-amber-500/20 text-amber-300"
                    : "border-slate-800 bg-[#060A12] text-slate-400 hover:text-slate-200"
                }`}
              >
                {data.config.autoCompoundProfits ? "📈 رشد مرکب: روشن" : "رشد مرکب"}
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1460px] space-y-6 px-4 pt-6 sm:px-6">
        {/* Kill-Switch Active Warning Banner */}
        {data.config.killSwitchActive && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/60 bg-rose-500/15 px-5 py-3.5 text-xs text-rose-200 shadow-lg">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-5 w-5 shrink-0 text-rose-400" />
              <div>
                <span className="font-extrabold text-white">
                  سپر توقف اضطراری (Kill-Switch) فعال است:
                </span>{" "}
                ارسال هرگونه سفارش جدید در والکس و نوبیتکس و همچنین ربات خودکار موقتاً قفل شده است.
              </div>
            </div>
            <button
              type="button"
              disabled={togglingKill}
              onClick={handleToggleKillSwitch}
              className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-extrabold text-slate-950 transition hover:bg-emerald-400"
            >
              <Unlock className="h-3.5 w-3.5" />
              <span>باز کردن قفل ایمنی</span>
            </button>
          </div>
        )}

        {/* Live Mode Geo-IP Diagnostic Banner (Auto-hides when hosted on Iranian Server!) */}
        {data.config.tradingMode === "LIVE" &&
          data.snapshot.feedMode !== "DIRECT_IR" &&
          !data.config.iranBridgeOnline && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-500/50 bg-sky-500/10 px-5 py-3.5 text-xs text-sky-100 shadow-lg">
              <div className="space-y-1">
                <div className="font-extrabold text-emerald-300">
                  🎁 استقرار ۱۰۰٪ رایگان همیشگی + اتصال مستقیم والکس و نوبیتکس (۰ تومان)
                </div>
                <p className="text-slate-300">
                  بسته آماده سرورهای رایگان (`Liara` با اعتبار هدیه ایران، `Render.com` و `Vercel + Neon` رایگان دائمی با ساخت خودکار دیتابیس) + دستور یک‌خطی پل رایگان موبایل اندروید (`Termux`) آماده است:
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBridgeModal(true)}
                className="flex shrink-0 items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-md transition hover:bg-emerald-400"
              >
                <Radio className="h-4 w-4" />
                <span>دریافت سرور رایگان (۰ تومان)</span>
              </button>
            </div>
          )}

        {/* 4 KPI Summary Cards */}
        <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {/* KPI 1: Separated LIVE Verified vs PAPER Net Profit */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                {data.config.tradingMode === "LIVE"
                  ? "سود تاییدشده صرافی (LIVE)"
                  : "سود شبیه‌سازی کاغذی (PAPER)"}
              </span>
              <TrendingUp className="h-4 w-4 text-emerald-400" />
            </div>
            <div
              className="font-num mt-2 text-2xl font-extrabold text-emerald-400"
              dir="ltr"
            >
              {data.config.tradingMode === "LIVE"
                ? `${formatSignedInt(data.summary.liveVerifiedProfitIrt)} تومان`
                : `${formatSignedInt(data.summary.paperProfitIrt)} تومان`}
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
              <span>
                واقعی صرافی:{" "}
                <strong className="font-num text-emerald-300">
                  {data.summary.liveVerifiedCount} سفارش
                </strong>
              </span>
              <span>
                کاغذی:{" "}
                <strong className="font-num text-amber-300">
                  {data.summary.paperCount} ({formatCompactIrt(Math.abs(data.summary.paperProfitIrt))})
                </strong>
              </span>
            </div>
          </div>

          {/* KPI 2: Best Live Opportunity */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                بهترین سیگنال لحظه‌ای
              </span>
              <Zap className="h-4 w-4 text-amber-400" />
            </div>
            {topBestOpportunity ? (
              <>
                <div className="mt-2 flex items-baseline justify-between gap-2">
                  <span
                    className="font-num text-xl font-extrabold text-white"
                    dir="ltr"
                  >
                    {formatSignedInt(topBestOpportunity.netProfitIrt)} ت
                  </span>
                  <span
                    className="font-num rounded bg-emerald-500/15 px-2 py-0.5 text-xs font-bold text-emerald-300"
                    dir="ltr"
                  >
                    {formatSignedPct(topBestOpportunity.netProfitPct)}
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="truncate text-slate-400">
                    {topBestOpportunity.strategyLabel} • {topBestOpportunity.coin}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewOpportunity(topBestOpportunity)}
                    className="shrink-0 font-bold text-emerald-400 hover:text-emerald-300"
                  >
                    اجرا ←
                  </button>
                </div>
              </>
            ) : (
              <div className="mt-3 text-xs text-slate-400">در حال اسکن بازار...</div>
            )}
          </div>

          {/* KPI 3: Combined Wallex + Nobitex Liquidity */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                موجودی کل والکس + نوبیتکس
              </span>
              <Wallet className="h-4 w-4 text-sky-400" />
            </div>
            <div className="font-num mt-2 text-2xl font-extrabold text-white" dir="ltr">
              {formatInt(
                data.summary.wallexTotalValueIrt +
                  data.summary.nobitexTotalValueIrt
              )}{" "}
              <span className="text-xs font-normal text-slate-400">تومان</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
              <span>
                والکس:{" "}
                <strong className="font-num text-sky-300">
                  {Math.round(
                    data.summary.wallexTotalValueIrt / 1_000_000
                  ).toLocaleString("en-US")}
                  M
                </strong>
              </span>
              <span>
                نوبیتکس:{" "}
                <strong className="font-num text-purple-300">
                  {Math.round(
                    data.summary.nobitexTotalValueIrt / 1_000_000
                  ).toLocaleString("en-US")}
                  M
                </strong>
              </span>
            </div>
          </div>

          {/* KPI 4: Execution Latency & Fees */}
          <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-400">
                میانگین زمان اجرا و تلگرام
              </span>
              <Clock className="h-4 w-4 text-purple-400" />
            </div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="font-num text-2xl font-extrabold text-white" dir="ltr">
                {data.summary.avgExecutionMs}ms
              </span>
              <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[11px] font-bold text-sky-300">
                {data.config.telegramAutoSend
                  ? "گزارش خودکار فعال"
                  : "گزارش دستی"}
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
              <span>
                فرصت‌های سودده فعال:{" "}
                <strong className="font-num text-emerald-300">
                  {data.snapshot.stats.profitableTriangular +
                    data.snapshot.stats.profitableTwoWay}
                </strong>
              </span>
              <span>از {data.snapshot.stats.totalScannedRoutes} مسیر</span>
            </div>
          </div>
        </section>

        {/* Navigation Tabs */}
        <nav className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-[#0C1322] p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab("triangular")}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                activeTab === "triangular"
                  ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20"
                  : "text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <GitMerge className="h-4 w-4" />
              <span>آربیتراژ مثلثی (والکس و نوبیتکس)</span>
              <span
                className={`font-num rounded-full px-2 py-0.5 text-[10px] ${
                  activeTab === "triangular"
                    ? "bg-slate-950/20 text-slate-950"
                    : "bg-slate-800 text-slate-300"
                }`}
              >
                {data.snapshot.triangularOpportunities.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("twoway")}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                activeTab === "twoway"
                  ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20"
                  : "text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <ArrowLeftRight className="h-4 w-4" />
              <span>آربیتراژ دوطرفه (والکس ↔ نوبیتکس)</span>
              <span
                className={`font-num rounded-full px-2 py-0.5 text-[10px] ${
                  activeTab === "twoway"
                    ? "bg-slate-950/20 text-slate-950"
                    : "bg-slate-800 text-slate-300"
                }`}
              >
                {data.snapshot.twoWayOpportunities.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("rebalance")}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                activeTab === "rebalance"
                  ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20"
                  : "text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <Scale className="h-4 w-4" />
              <span>توازن هوشمند و قوانین ارزها</span>
              {data.skewRecommendations.some((s) => s.severity === "skewed") && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    activeTab === "rebalance"
                      ? "bg-slate-950/20 text-slate-950"
                      : "bg-amber-500/20 text-amber-300"
                  }`}
                >
                  !
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("backtest")}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                activeTab === "backtest"
                  ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20"
                  : "text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <FlaskConical className="h-4 w-4" />
              <span>بک‌تست و شبیه‌ساز مثلثی</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("journal")}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                activeTab === "journal"
                  ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20"
                  : "text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <LineChart className="h-4 w-4" />
              <span>لاگ اجراهای FILLED و نمودار سود</span>
              <span
                className={`font-num rounded-full px-2 py-0.5 text-[10px] ${
                  activeTab === "journal"
                    ? "bg-slate-950/20 text-slate-950"
                    : "bg-slate-800 text-slate-300"
                }`}
              >
                {data.executions.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("settings")}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                activeTab === "settings"
                  ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20"
                  : "text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <Settings2 className="h-4 w-4" />
              <span>کیف‌پول‌ها، API و تنظیمات تلگرام</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab("guide")}
              className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-extrabold transition ${
                activeTab === "guide"
                  ? "bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/20"
                  : "text-slate-300 hover:bg-slate-800/70"
              }`}
            >
              <BookOpen className="h-4 w-4" />
              <span>راهنمای اندروید و کامپیوتر</span>
            </button>
          </div>

          {(activeTab === "triangular" || activeTab === "twoway") && (
            <div className="flex flex-wrap items-center gap-2.5 px-2">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={onlyProfitable}
                  onChange={(e) => setOnlyProfitable(e.target.checked)}
                  className="accent-emerald-500"
                />
                <span>فقط سود خالص مثبت</span>
              </label>

              <div className="relative">
                <Search className="pointer-events-none absolute right-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی ارز (LTC, TON, XRP...)"
                  className="w-48 rounded-xl border border-slate-800 bg-[#070B14] py-1.5 pr-8 pl-3 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          )}
        </nav>

        {/* SCANNER VIEWS WITH HEATMAP + SIDE-BY-SIDE LIVE TELEGRAM BOT FEED */}
        {(activeTab === "triangular" || activeTab === "twoway") && (
          <>
            <SpreadHeatmapStrip
              rows={data.snapshot.heatmapRows}
              onSelectOpportunityId={(oppId) => {
                const found = [
                  ...data.snapshot.triangularOpportunities,
                  ...data.snapshot.twoWayOpportunities,
                ].find((x) => x.id === oppId);
                if (found) setPreviewOpportunity(found);
              }}
            />

            <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            {/* Left 8 Cols: Active Scanner Table */}
            <div className="space-y-6 xl:col-span-8">
              {activeTab === "triangular" ? (
                <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                    <div>
                      <h2 className="text-base font-bold text-white">
                        فرصت‌های زنده آربیتراژ مثلثی (داخل یک صرافی)
                      </h2>
                      <p className="text-xs text-slate-400">
                        تبدیل ۳ پله‌ای آنی (`IRT → COIN → USDT → IRT` و برعکس) بدون نیاز به انتقال شبکه
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {[
                        { id: "all", label: "والکس + نوبیتکس" },
                        { id: "wallex", label: "فقط والکس" },
                        { id: "nobitex", label: "فقط نوبیتکس" },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() =>
                            setTriExchangeFilter(
                              f.id as typeof triExchangeFilter
                            )
                          }
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            triExchangeFilter === f.id
                              ? "border-sky-500/50 bg-sky-500/15 text-sky-300"
                              : "border-slate-800 bg-[#070B14] text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full min-w-[760px] text-right text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-3 px-2.5 font-medium">صرافی / نوع</th>
                          <th className="py-3 px-2.5 font-medium">مسیر مثلثی</th>
                          <th className="py-3 px-2.5 font-medium">
                            کارمزد کل | اسلیپیج
                          </th>
                          <th className="py-3 px-2.5 font-medium">
                            سود/زیان خالص ({formatCompactIrt(capitalIrt)} ت)
                          </th>
                          <th className="py-3 px-2.5 font-medium">عملیات</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {filteredTriangular.map((opp) => {
                          const positive = opp.netProfitIrt > 0;
                          const isBusy = quickExecId === opp.id;
                          return (
                            <tr
                              key={opp.id}
                              className="transition hover:bg-slate-800/30"
                            >
                              <td className="py-3.5 px-2.5">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                      opp.exchangePrimary === "wallex"
                                        ? "bg-sky-500/15 text-sky-300 border border-sky-500/30"
                                        : "bg-purple-500/15 text-purple-300 border border-purple-500/30"
                                    }`}
                                  >
                                    {opp.strategyLabel}
                                  </span>
                                </div>
                                <div className="mt-1 text-[11px] text-slate-400">
                                  {opp.coinNameFa} ({opp.directionTag}) •{" "}
                                  <span className="font-num">
                                    {opp.estimatedExecutionMs}ms
                                  </span>
                                </div>
                              </td>

                              <td className="py-3.5 px-2.5">
                                <div
                                  className="font-num font-bold text-white"
                                  dir="ltr"
                                >
                                  {opp.path}
                                </div>
                                <div className="font-num mt-0.5 text-[11px] text-sky-400" dir="ltr">
                                  اسپرد ناخالص: {formatSignedPct(opp.grossSpreadPct)}
                                </div>
                              </td>

                              <td className="py-3.5 px-2.5">
                                <div className="font-num text-amber-300" dir="ltr">
                                  {formatInt(opp.totalFeeIrt)} تومان
                                </div>
                                <div className="font-num mt-0.5 text-[11px] text-slate-400" dir="ltr">
                                  اسلیپیج: {formatInt(opp.slippageIrt)} ت
                                </div>
                              </td>

                              <td className="py-3.5 px-2.5">
                                <div
                                  className={`font-num text-sm font-extrabold ${
                                    positive
                                      ? "text-emerald-400"
                                      : "text-rose-400"
                                  }`}
                                  dir="ltr"
                                >
                                  {formatSignedInt(opp.netProfitIrt)} تومان
                                </div>
                                <div
                                  className={`font-num text-[11px] font-semibold ${
                                    positive
                                      ? "text-emerald-300"
                                      : "text-rose-300"
                                  }`}
                                  dir="ltr"
                                >
                                  ({formatSignedPct(opp.netProfitPct)})
                                </div>
                              </td>

                              <td className="py-3.5 px-2.5">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => executeOpportunityNow(opp)}
                                    className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                                      positive
                                        ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400 shadow-md shadow-emerald-500/15"
                                        : "border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
                                    } disabled:opacity-50`}
                                  >
                                    <Zap className="h-3.5 w-3.5" />
                                    <span>{isBusy ? "..." : "اجرای سریع"}</span>
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => setPreviewOpportunity(opp)}
                                    title="مشاهده پله‌ها و پیش‌نمایش پیام تلگرام"
                                    className="rounded-xl border border-slate-700/80 bg-[#070B14] p-2 text-slate-300 transition hover:border-sky-500/50 hover:text-sky-300"
                                  >
                                    <Eye className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                /* TWO-WAY ARBITRAGE VIEW (WALLEX <-> NOBITEX) */
                <>
                  <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
                      <div>
                        <h2 className="text-base font-bold text-white">
                          فرصت‌های آربیتراژ دوطرفه هم‌زمان (والکس ↔ نوبیتکس)
                        </h2>
                        <p className="text-xs text-slate-400">
                          خرید آنی در صرافی ارزان‌تر و فروش هم‌زمان از موجودی صرافی گران‌تر بدون ریسک زمان انتقال بلاکچین
                        </p>
                      </div>

                      {!data.config.enableTwoWay && (
                        <button
                          type="button"
                          onClick={async () => {
                            await fetch("/api/config", {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ enableTwoWay: true }),
                            });
                            await refreshWorkspace();
                            showToast(
                              "موتور آربیتراژ دوطرفه والکس ↔ نوبیتکس فعال شد."
                            );
                          }}
                          className="rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                        >
                          فعال‌سازی اسکنر دوطرفه
                        </button>
                      )}
                    </div>

                    <div className="mt-4 overflow-x-auto">
                      <table className="w-full min-w-[760px] text-right text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-3 px-2.5 font-medium">ارز / وضعیت موجودی</th>
                            <th className="py-3 px-2.5 font-medium">مسیر دوطرفه</th>
                            <th className="py-3 px-2.5 font-medium">
                              کارمزد کل | اسلیپیج
                            </th>
                            <th className="py-3 px-2.5 font-medium">
                              سود/زیان خالص ({formatCompactIrt(capitalIrt)} ت)
                            </th>
                            <th className="py-3 px-2.5 font-medium">عملیات</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {filteredTwoWay.map((opp) => {
                            const positive = opp.netProfitIrt > 0;
                            const isBusy = quickExecId === opp.id;
                            return (
                              <tr
                                key={opp.id}
                                className="transition hover:bg-slate-800/30"
                              >
                                <td className="py-3.5 px-2.5">
                                  <div className="flex items-center gap-2">
                                    <span className="font-num text-sm font-extrabold text-white">
                                      {opp.coin}/IRT
                                    </span>
                                    <span className="text-[11px] text-slate-400">
                                      ({opp.coinNameFa})
                                    </span>
                                  </div>
                                  <div className="mt-1">
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        opp.inventoryReady
                                          ? "bg-emerald-500/15 text-emerald-300"
                                          : "bg-amber-500/15 text-amber-300"
                                      }`}
                                    >
                                      {opp.inventoryReady
                                        ? "موجودی دوطرفه آماده ✓"
                                        : "نیاز به توازن موجودی"}
                                    </span>
                                  </div>
                                </td>

                                <td className="py-3.5 px-2.5">
                                  <div className="font-bold text-sky-300">
                                    {opp.directionTag}
                                  </div>
                                  <div className="font-num mt-0.5 text-[11px] text-slate-400" dir="ltr">
                                    Ask {formatInt(opp.legs[0]?.price ?? 0)} → Bid{" "}
                                    {formatInt(opp.legs[1]?.price ?? 0)} IRT
                                  </div>
                                </td>

                                <td className="py-3.5 px-2.5">
                                  <div className="font-num text-amber-300" dir="ltr">
                                    {formatInt(opp.totalFeeIrt)} تومان
                                  </div>
                                  <div className="font-num mt-0.5 text-[11px] text-slate-400" dir="ltr">
                                    اسلیپیج: {formatInt(opp.slippageIrt)} ت
                                  </div>
                                </td>

                                <td className="py-3.5 px-2.5">
                                  <div
                                    className={`font-num text-sm font-extrabold ${
                                      positive
                                        ? "text-emerald-400"
                                        : "text-rose-400"
                                    }`}
                                    dir="ltr"
                                  >
                                    {formatSignedInt(opp.netProfitIrt)} تومان
                                  </div>
                                  <div
                                    className={`font-num text-[11px] font-semibold ${
                                      positive
                                        ? "text-emerald-300"
                                        : "text-rose-300"
                                    }`}
                                    dir="ltr"
                                  >
                                    ({formatSignedPct(opp.netProfitPct)})
                                  </div>
                                </td>

                                <td className="py-3.5 px-2.5">
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      disabled={isBusy}
                                      onClick={() => executeOpportunityNow(opp)}
                                      className={`flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
                                        positive
                                          ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                                          : "border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700"
                                      } disabled:opacity-50`}
                                    >
                                      <Zap className="h-3.5 w-3.5" />
                                      <span>{isBusy ? "..." : "اجرای دوطرفه"}</span>
                                    </button>

                                    <button
                                      type="button"
                                      onClick={() => setPreviewOpportunity(opp)}
                                      className="rounded-xl border border-slate-700/80 bg-[#070B14] p-2 text-slate-300 transition hover:border-sky-500/50 hover:text-sky-300"
                                    >
                                      <Eye className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Side-by-side Wallex vs Nobitex Price Matrix */}
                  <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-5">
                    <h3 className="text-sm font-bold text-white">
                      ماتریس مقایسه لحظه‌ای تابلو والکس و نوبیتکس
                    </h3>
                    <div className="mt-3 overflow-x-auto">
                      <table className="w-full min-w-[680px] text-right text-xs">
                        <thead>
                          <tr className="border-b border-slate-800 text-slate-400">
                            <th className="py-2.5 px-2 font-medium">رمزارز</th>
                            <th className="py-2.5 px-2 font-medium">نرخ جهانی</th>
                            <th className="py-2.5 px-2 font-medium">والکس (Ask / Bid)</th>
                            <th className="py-2.5 px-2 font-medium">نوبیتکس (Ask / Bid)</th>
                            <th className="py-2.5 px-2 font-medium">بهترین اسپرد دوطرفه</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/60">
                          {data.snapshot.marketMatrix.map((m) => (
                            <tr key={m.coin} className="hover:bg-slate-800/20">
                              <td className="py-2.5 px-2">
                                <span className="font-num font-bold text-white">
                                  {m.coin}
                                </span>{" "}
                                <span className="text-slate-400">({m.nameFa})</span>
                              </td>
                              <td className="font-num py-2.5 px-2 text-slate-300" dir="ltr">
                                ${formatCoinPriceUsdt(m.globalUsdt)}
                              </td>
                              <td className="font-num py-2.5 px-2 text-sky-300" dir="ltr">
                                {formatInt(m.wallexIrtAsk)} / {formatInt(m.wallexIrtBid)}
                              </td>
                              <td className="font-num py-2.5 px-2 text-purple-300" dir="ltr">
                                {formatInt(m.nobitexIrtAsk)} / {formatInt(m.nobitexIrtBid)}
                              </td>
                              <td className="py-2.5 px-2">
                                <span className="font-num font-bold text-emerald-300" dir="ltr">
                                  {formatSignedPct(m.twoWaySpreadPct)}
                                </span>
                                <span className="mr-2 text-[10px] text-slate-400">
                                  ({m.bestDirection})
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>

              {/* Right 4 Cols: Live Telegram Bot Outbox Feed (Hidden on small phones here because Telegram has its own dedicated bottom tab!) */}
              <div className="hidden md:block xl:col-span-4">
                <TelegramFeedPanel
                  messages={data.telegramFeed}
                  hasTelegramCredentials={data.config.hasTelegramCredentials}
                  chatIdMasked={data.config.telegramChatIdMasked}
                  vaultLocked={data.config.telegramVaultLocked}
                  onOpenVaultModal={() => setShowVaultModal(true)}
                  onRefresh={() => refreshWorkspace()}
                />
              </div>
            </div>
          </>
        )}

        {/* TAB: MOBILE 3-STEP QUICK WIZARD */}
        {activeTab === "mobile_setup" && (
          <MobileQuickWizard
            config={data.config}
            bestOpportunity={topBestOpportunity}
            onExecuteSample={async (opp) => {
              await executeOpportunityNow(opp);
            }}
            onSwitchMode={handleSwitchMode}
            onOpenVaultModal={() => setShowVaultModal(true)}
            onRefresh={() => refreshWorkspace()}
            onShowToast={showToast}
          />
        )}

        {/* TAB: DEDICATED MOBILE TELEGRAM CONSOLE */}
        {activeTab === "telegram" && (
          <TelegramFeedPanel
            messages={data.telegramFeed}
            hasTelegramCredentials={data.config.hasTelegramCredentials}
            chatIdMasked={data.config.telegramChatIdMasked}
            vaultLocked={data.config.telegramVaultLocked}
            onOpenVaultModal={() => setShowVaultModal(true)}
            onRefresh={() => refreshWorkspace()}
          />
        )}

        {/* TAB: SMART INVENTORY REBALANCE & PER-COIN RULES */}
        {activeTab === "rebalance" && (
          <RebalanceAndCoinRulesPanel
            skewRecommendations={data.skewRecommendations}
            transfers={data.transfers}
            coinRules={data.coinRules}
            syncCoinCapitalsToGlobal={data.config.syncCoinCapitalsToGlobal}
            onRefresh={() => refreshWorkspace()}
            onShowToast={showToast}
          />
        )}

        {/* TAB 3: STRATEGY BACKTESTER & CUSTOM TRIANGULAR SIMULATOR */}
        {activeTab === "backtest" && (
          <BacktestAndSimulatorPanel
            config={data.config}
            snapshot={data.snapshot}
            onRefresh={() => refreshWorkspace()}
            onShowToast={showToast}
          />
        )}

        {/* TAB 4: EXECUTION JOURNAL & PNL CURVE */}
        {activeTab === "journal" && (
          <ExecutionJournalPanel
            executions={data.executions}
            strategyBreakdown={data.summary.strategyBreakdown}
            onRefresh={() => refreshWorkspace()}
            onShowToast={showToast}
          />
        )}

        {/* TAB 4: WALLETS, API KEYS, DIAGNOSTICS & TELEGRAM CONFIG */}
        {activeTab === "settings" && (
          <div className="space-y-6">
            <SystemHealthAndBrowserRelay
              onSyncedQuotes={() => refreshWorkspace()}
              onShowToast={showToast}
            />
            <WalletsAndConfigPanel
              config={data.config}
              balances={data.balances}
              wallexTotalValueIrt={data.summary.wallexTotalValueIrt}
              nobitexTotalValueIrt={data.summary.nobitexTotalValueIrt}
              onRefresh={() => refreshWorkspace()}
              onShowToast={showToast}
            />
          </div>
        )}

        {/* TAB: ANDROID & COMPUTER FULL USER GUIDE */}
        {activeTab === "guide" && <UserGuidePanel />}
      </main>

      {/* Iran Local Bridge Modal */}
      {showBridgeModal && (
        <IranBridgeModal
          config={data.config}
          onClose={() => setShowBridgeModal(false)}
          onSaved={() => refreshWorkspace()}
          onShowToast={showToast}
        />
      )}

      {/* Encrypted Telegram Vault Modal */}
      {showVaultModal && (
        <TelegramVaultModal
          config={data.config}
          onClose={() => setShowVaultModal(false)}
          onSaved={() => refreshWorkspace()}
          onShowToast={showToast}
        />
      )}

      {/* Order Leg Inspector & Telegram Preview Modal */}
      {previewOpportunity && (
        <ExecutionPreviewModal
          opportunity={previewOpportunity}
          tradingMode={data.config.tradingMode}
          onClose={() => setPreviewOpportunity(null)}
          onExecuted={async () => {
            await refreshWorkspace();
            showToast(
              "معامله با موفقیت FILLED شد و گزارش به فید تلگرام ارسال گردید."
            );
          }}
        />
      )}
    </div>
  );
}
