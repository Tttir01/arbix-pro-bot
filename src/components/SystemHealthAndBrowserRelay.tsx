"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  Activity,
  Globe,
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
  onSyncedQuotes: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

const COINS = ["LTC", "TRX", "TON", "XRP", "SOL", "ETH", "BTC", "DOGE"];

export function SystemHealthAndBrowserRelay({
  onSyncedQuotes,
  onShowToast,
}: SystemHealthAndBrowserRelayProps) {
  const [browserRelayOn, setBrowserRelayOn] = useState<boolean>(false);
  const [browserRelayStatus, setBrowserRelayStatus] = useState<string>("");
  const [runningDiag, setRunningDiag] = useState<boolean>(false);
  const [diagChecks, setDiagChecks] = useState<SubsystemHealth[] | null>(null);

  const syncFromUserBrowser = useCallback(async () => {
    try {
      const quotes: {
        wallexUsdtIrt?: { bid: number; ask: number; last: number };
        nobitexUsdtIrt?: { bid: number; ask: number; last: number };
        wallexCoinIrt: Record<string, { bid: number; ask: number; last: number }>;
        wallexCoinUsdt: Record<string, { bid: number; ask: number; last: number }>;
        nobitexCoinIrt: Record<string, { bid: number; ask: number; last: number }>;
        nobitexCoinUsdt: Record<string, { bid: number; ask: number; last: number }>;
      } = {
        wallexCoinIrt: {},
        wallexCoinUsdt: {},
        nobitexCoinIrt: {},
        nobitexCoinUsdt: {},
      };

      let anyFetched = false;

      const [wRes, nRes] = await Promise.allSettled([
        fetch("https://api.wallex.ir/v1/markets", {
          signal: AbortSignal.timeout(3200),
        }),
        fetch(
          "https://apiv2.nobitex.ir/market/stats?srcCurrency=usdt,ltc,trx,ton,xrp,sol,eth,btc,doge&dstCurrency=rls,usdt",
          { signal: AbortSignal.timeout(3200) }
        ),
      ]);

      if (wRes.status === "fulfilled" && wRes.value.ok) {
        const j = await wRes.value.json();
        const syms = j?.result?.symbols || {};
        const u = syms["USDTTMN"]?.stats;
        if (u?.bidPrice && u?.askPrice) {
          quotes.wallexUsdtIrt = {
            bid: Math.round(Number(u.bidPrice)),
            ask: Math.round(Number(u.askPrice)),
            last: Math.round(Number(u.lastPrice) || Number(u.bidPrice)),
          };
          anyFetched = true;
        }
        for (const c of COINS) {
          const sIrt = syms[c + "TMN"]?.stats;
          if (sIrt?.bidPrice && sIrt?.askPrice) {
            quotes.wallexCoinIrt[c] = {
              bid: Math.round(Number(sIrt.bidPrice)),
              ask: Math.round(Number(sIrt.askPrice)),
              last: Math.round(Number(sIrt.lastPrice) || Number(sIrt.bidPrice)),
            };
          }
          const sUsdt = syms[c + "USDT"]?.stats;
          if (sUsdt?.bidPrice && sUsdt?.askPrice) {
            quotes.wallexCoinUsdt[c] = {
              bid: Number(sUsdt.bidPrice),
              ask: Number(sUsdt.askPrice),
              last: Number(sUsdt.lastPrice) || Number(sUsdt.bidPrice),
            };
          }
        }
      }

      if (nRes.status === "fulfilled" && nRes.value.ok) {
        const j = await nRes.value.json();
        const st = j?.stats || {};
        if (st["usdt-rls"]?.bestBuy) {
          quotes.nobitexUsdtIrt = {
            bid: Math.round(Number(st["usdt-rls"].bestBuy) / 10),
            ask: Math.round(Number(st["usdt-rls"].bestSell) / 10),
            last: Math.round(
              Number(st["usdt-rls"].latest || st["usdt-rls"].bestBuy) / 10
            ),
          };
          anyFetched = true;
        }
        for (const c of COINS) {
          const low = c.toLowerCase();
          if (st[low + "-rls"]?.bestBuy) {
            quotes.nobitexCoinIrt[c] = {
              bid: Math.round(Number(st[low + "-rls"].bestBuy) / 10),
              ask: Math.round(Number(st[low + "-rls"].bestSell) / 10),
              last: Math.round(
                Number(st[low + "-rls"].latest || st[low + "-rls"].bestBuy) / 10
              ),
            };
          }
          if (st[low + "-usdt"]?.bestBuy) {
            quotes.nobitexCoinUsdt[c] = {
              bid: Number(st[low + "-usdt"].bestBuy),
              ask: Number(st[low + "-usdt"].bestSell),
              last: Number(
                st[low + "-usdt"].latest || st[low + "-usdt"].bestBuy
              ),
            };
          }
        }
      }

      if (anyFetched) {
        await fetch("/api/bridge/browser-sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ quotes }),
        });
        setBrowserRelayStatus(
          "🟢 تابلو واقعی والکس/نوبیتکس از مرورگر ایران شما همگام‌سازی شد."
        );
        await onSyncedQuotes();
      } else {
        setBrowserRelayStatus(
          "🟠 مرورگر شما با VPN باز است یا CORS صرافی مسدود شد؛ برای ثبت سفارش از تب پل رایگان گوشی/PC استفاده کنید."
        );
      }
    } catch {
      setBrowserRelayStatus(
        "🟠 دسترسی مستقیم مرورگر محدود شد؛ برای سفارش واقعی از اسکریپت پل رایگان استفاده نمایید."
      );
    }
  }, [onSyncedQuotes]);

  useEffect(() => {
    if (!browserRelayOn) return;
    const initialSync = window.setTimeout(() => {
      void syncFromUserBrowser();
    }, 0);
    const t = window.setInterval(() => {
      void syncFromUserBrowser();
    }, 6000);
    return () => {
      window.clearTimeout(initialSync);
      window.clearInterval(t);
    };
  }, [browserRelayOn, syncFromUserBrowser]);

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
              پایش سلامت زیرسیستم‌ها و رله مستقیم مرورگر ایران (بدون نصب)
            </h3>
            <p className="text-xs text-slate-400">
              بررسی زنده دیتابیس رمزشده، ربات تلگرام، والکس و نوبیتکس + دریافت مستقیم نرخ از مرورگر شما در ایران
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !browserRelayOn;
              setBrowserRelayOn(next);
              if (!next) setBrowserRelayStatus("");
            }}
            className={`flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition ${
              browserRelayOn
                ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-200"
                : "border-slate-700 bg-[#070B14] text-slate-300 hover:border-sky-500/50"
            }`}
          >
            <Globe className="h-3.5 w-3.5 text-sky-400" />
            <span>
              {browserRelayOn
                ? "رله مرورگر ایران: روشن ✓"
                : "روشن کردن رله مرورگر ایران"}
            </span>
          </button>

          <button
            type="button"
            disabled={runningDiag}
            onClick={handleRunDiagnostics}
            className="flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-extrabold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${runningDiag ? "animate-spin" : ""}`}
            />
            <span>اجرای عیب‌یاب کامل سیستم</span>
          </button>
        </div>
      </div>

      {browserRelayStatus && (
        <div className="mt-3 rounded-xl border border-slate-800 bg-[#070B14] px-3.5 py-2 text-xs text-slate-300">
          {browserRelayStatus}
        </div>
      )}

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
