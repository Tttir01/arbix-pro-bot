"use client";

import React, { useState } from "react";
import {
  Wallet,
  Scale,
  PlusCircle,
  Send,
  KeyRound,
  Save,
  CheckCircle2,
  AlertTriangle,
  Sliders,
  Lock,
  Unlock,
} from "lucide-react";
import { ExchangeBalanceRow } from "@/db/schema";
import { SafeArbixConfig } from "@/lib/workspace-data";
import { formatCoinAmount, formatInt } from "@/lib/format";

interface WalletsAndConfigPanelProps {
  config: SafeArbixConfig;
  balances: ExchangeBalanceRow[];
  wallexTotalValueIrt: number;
  nobitexTotalValueIrt: number;
  onRefresh: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export function WalletsAndConfigPanel({
  config,
  balances,
  wallexTotalValueIrt,
  nobitexTotalValueIrt,
  onRefresh,
  onShowToast,
}: WalletsAndConfigPanelProps) {
  // Telegram Vault Settings (Chat ID & Bot Token kept masked & encrypted)
  const [botToken, setBotToken] = useState("");
  const [chatId, setChatId] = useState("");
  const [vaultUnlocked, setVaultUnlocked] = useState(
    !config.telegramVaultLocked
  );
  const [telegramAutoSend, setTelegramAutoSend] = useState(
    config.telegramAutoSend
  );
  const [verifyingTg, setVerifyingTg] = useState(false);
  const [registeringTgWebhook, setRegisteringTgWebhook] = useState(false);
  const [tgVerifyStatus, setTgVerifyStatus] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Exchange Fees & API Keys
  const [wallexIrtFee, setWallexIrtFee] = useState(config.wallexIrtFeePct);
  const [wallexUsdtFee, setWallexUsdtFee] = useState(config.wallexUsdtFeePct);
  const [nobitexIrtFee, setNobitexIrtFee] = useState(config.nobitexIrtFeePct);
  const [nobitexUsdtFee, setNobitexUsdtFee] = useState(config.nobitexUsdtFeePct);
  const [minNetProfitPct, setMinNetProfitPct] = useState(config.minNetProfitPct);
  const [maxSlippagePct, setMaxSlippagePct] = useState(config.maxSlippagePct);
  const [dailyMaxLossIrt, setDailyMaxLossIrt] = useState(config.dailyMaxLossIrt);
  const [maxOrderCapitalIrt, setMaxOrderCapitalIrt] = useState(
    config.maxOrderCapitalIrt
  );
  const [cooldownSeconds, setCooldownSeconds] = useState(config.cooldownSeconds);
  const [wallexApiKey, setWallexApiKey] = useState("");
  const [nobitexApiToken, setNobitexApiToken] = useState("");
  const [savingCfg, setSavingCfg] = useState(false);

  // Wallet actions
  const [walletBusy, setWalletBusy] = useState(false);
  const [editingBalId, setEditingBalId] = useState<number | null>(null);
  const [editBalValue, setEditBalValue] = useState<string>("");

  const assetsOrder = [
    "IRT",
    "USDT",
    "LTC",
    "TRX",
    "TON",
    "XRP",
    "SOL",
    "ETH",
    "BTC",
    "DOGE",
  ];

  async function handleWalletAction(action: "rebalance_50_50" | "topup_paper") {
    setWalletBusy(true);
    try {
      const res = await fetch("/api/balances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        await onRefresh();
        onShowToast(json.message || "موجودی کیف‌پول‌ها به‌روزرسانی شد.");
      }
    } finally {
      setWalletBusy(false);
    }
  }

  async function handleSaveSingleBalance(id: number) {
    setWalletBusy(true);
    try {
      const res = await fetch("/api/balances", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_single",
          id,
          freeAmount: Number(editBalValue),
        }),
      });
      if (res.ok) {
        setEditingBalId(null);
        await onRefresh();
        onShowToast("موجودی دارایی در پایگاه داده ذخیره شد.");
      }
    } finally {
      setWalletBusy(false);
    }
  }

  async function handleSaveAllSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingCfg(true);
    try {
      const payload: Record<string, unknown> = {
        wallexIrtFeePct: wallexIrtFee,
        wallexUsdtFeePct: wallexUsdtFee,
        nobitexIrtFeePct: nobitexIrtFee,
        nobitexUsdtFeePct: nobitexUsdtFee,
        minNetProfitPct,
        maxSlippagePct,
        dailyMaxLossIrt,
        maxOrderCapitalIrt,
        cooldownSeconds,
        telegramAutoSend,
      };
      if (vaultUnlocked && (botToken.trim() || chatId.trim())) {
        payload.unlockVault = true;
        payload.lockAfterSave = true;
        if (botToken.trim()) payload.telegramBotToken = botToken.trim();
        if (chatId.trim()) payload.telegramChatId = chatId.trim();
      }
      if (wallexApiKey.trim()) payload.wallexApiKey = wallexApiKey.trim();
      if (nobitexApiToken.trim()) payload.nobitexApiToken = nobitexApiToken.trim();

      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (res.ok && json.ok) {
        setBotToken("");
        setChatId("");
        setVaultUnlocked(false);
        setWallexApiKey("");
        setNobitexApiToken("");
        await onRefresh();
        onShowToast("🔐 تنظیمات Arbix Pro ذخیره شد و گاوصندوق تلگرام قفل گردید.");
      } else {
        onShowToast(json.error || "خطا در ذخیره تنظیمات");
      }
    } finally {
      setSavingCfg(false);
    }
  }

  async function handleVerifyTelegram() {
    setVerifyingTg(true);
    setTgVerifyStatus(null);
    try {
      if (vaultUnlocked && (botToken.trim() || chatId.trim())) {
        await fetch("/api/config", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            unlockVault: true,
            lockAfterSave: true,
            ...(botToken.trim() ? { telegramBotToken: botToken.trim() } : {}),
            ...(chatId.trim() ? { telegramChatId: chatId.trim() } : {}),
          }),
        });
        setBotToken("");
        setChatId("");
        setVaultUnlocked(false);
      }

      const res = await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify",
          botToken: botToken.trim(),
          chatId: chatId.trim(),
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setTgVerifyStatus({
          ok: true,
          text: json.testMessageSent
            ? `متصل شد! ربات @${json.botUsername} تأیید و پیام آزمایشی به شناسه محفوظ (${
                json.maskedChatId || config.telegramChatIdMasked
              }) ارسال شد.`
            : `ربات @${json.botUsername} تأیید شد. برای دریافت پیام، Chat ID را نیز ثبت نمایید.`,
        });
        await onRefresh();
      } else {
        setTgVerifyStatus({
          ok: false,
          text: json.error || "خطا در بررسی ربات تلگرام",
        });
      }
    } finally {
      setVerifyingTg(false);
    }
  }

  async function handleRegisterTelegramWebhook() {
    setRegisteringTgWebhook(true);
    setTgVerifyStatus(null);
    try {
      const res = await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "register_webhook" }),
      });
      const json = await res.json();
      setTgVerifyStatus({
        ok: Boolean(json.ok),
        text: json.ok
          ? "وبهوک امن ثبت شد؛ کلیک دکمه‌های تلگرام باید فوری پاسخ بگیرد."
          : json.error || "ثبت وبهوک ناموفق بود.",
      });
    } catch {
      setTgVerifyStatus({ ok: false, text: "ارتباط با سرور برای ثبت وبهوک ناموفق بود." });
    } finally {
      setRegisteringTgWebhook(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left 7 Cols: Wallex & Nobitex Two-Way Inventory Table */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-6 xl:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-400">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                موجودی واقعی صرافی‌ها (همگام‌سازی read-only)
              </h3>
              <p className="text-xs leading-5 text-amber-200/80">
                این مقادیر از آخرین پاسخ API صرافی‌ها دریافت می‌شوند و فقط‌خواندنی هستند؛ حالت PAPER صرفاً اجرای شبیه‌سازی معاملات را کنترل می‌کند.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={true}
              onClick={() => handleWalletAction("rebalance_50_50")}
              className="flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-500/20 disabled:opacity-50"
            >
              <Scale className="h-3.5 w-3.5" />
              <span>توازن محلی ۵۰/۵۰ (PAPER)</span>
            </button>
            <button
              type="button"
              disabled={true}
              onClick={() => handleWalletAction("topup_paper")}
              className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-50"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              <span>شارژ +50M کاغذی</span>
            </button>
          </div>
        </div>

        {/* Valuation Summary Cards */}
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-800 bg-[#070B14] p-3.5">
            <div className="text-xs text-slate-400">ارزش تقریبی موجودی والکس</div>
            <div className="font-num mt-1 text-lg font-extrabold text-sky-300" dir="ltr">
              {formatInt(wallexTotalValueIrt)} IRT
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-[#070B14] p-3.5">
            <div className="text-xs text-slate-400">ارزش تقریبی موجودی نوبیتکس</div>
            <div className="font-num mt-1 text-lg font-extrabold text-purple-300" dir="ltr">
              {formatInt(nobitexTotalValueIrt)} IRT
            </div>
          </div>
        </div>

        {/* Asset Comparison Table */}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 px-3 font-medium">دارایی</th>
                <th className="py-2.5 px-3 font-medium">موجودی آزاد والکس</th>
                <th className="py-2.5 px-3 font-medium">موجودی آزاد نوبیتکس</th>
                <th className="py-2.5 px-3 font-medium">مجموع دو صرافی</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {assetsOrder.map((asset) => {
                const wRow = balances.find(
                  (b) => b.exchange === "wallex" && b.asset === asset
                );
                const nRow = balances.find(
                  (b) => b.exchange === "nobitex" && b.asset === asset
                );
                const wAmt = wRow?.freeAmount ?? 0;
                const nAmt = nRow?.freeAmount ?? 0;
                const total = wAmt + nAmt;

                return (
                  <tr key={asset} className="hover:bg-slate-800/25">
                    <td className="py-3 px-3">
                      <span className="font-num font-bold text-white">
                        {asset}
                      </span>
                    </td>

                    {/* Wallex Balance Cell */}
                    <td className="py-3 px-3">
                      {wRow && editingBalId === wRow.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            dir="ltr"
                            value={editBalValue}
                            onChange={(e) => setEditBalValue(e.target.value)}
                            className="font-num w-28 rounded border border-sky-500 bg-[#070B14] px-2 py-1 text-xs text-white"
                          />
                          <button
                            type="button"
                            disabled={true}
                            onClick={() => handleSaveSingleBalance(wRow.id)}
                            className="rounded bg-emerald-500 px-2 py-1 text-[10px] font-bold text-slate-950"
                          >
                            ثبت
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (!wRow) return;
                            setEditingBalId(wRow.id);
                            setEditBalValue(String(wRow.freeAmount));
                          }}
                          className="font-num text-sky-300 hover:underline"
                          dir="ltr"
                          title="برای ویرایش کلیک کنید"
                        >
                          {asset === "IRT"
                            ? `${formatInt(wAmt)} ت`
                            : formatCoinAmount(wAmt)}
                        </button>
                      )}
                    </td>

                    {/* Nobitex Balance Cell */}
                    <td className="py-3 px-3">
                      {nRow && editingBalId === nRow.id ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            dir="ltr"
                            value={editBalValue}
                            onChange={(e) => setEditBalValue(e.target.value)}
                            className="font-num w-28 rounded border border-purple-500 bg-[#070B14] px-2 py-1 text-xs text-white"
                          />
                          <button
                            type="button"
                            disabled={true}
                            onClick={() => handleSaveSingleBalance(nRow.id)}
                            className="rounded bg-emerald-500 px-2 py-1 text-[10px] font-bold text-slate-950"
                          >
                            ثبت
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (!nRow) return;
                            setEditingBalId(nRow.id);
                            setEditBalValue(String(nRow.freeAmount));
                          }}
                          className="font-num text-purple-300 hover:underline"
                          dir="ltr"
                          title="برای ویرایش کلیک کنید"
                        >
                          {asset === "IRT"
                            ? `${formatInt(nAmt)} ت`
                            : formatCoinAmount(nAmt)}
                        </button>
                      )}
                    </td>

                    <td className="py-3 px-3">
                      <span className="font-num font-semibold text-slate-200" dir="ltr">
                        {asset === "IRT"
                          ? `${formatInt(total)} ت`
                          : formatCoinAmount(total)}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Right 5 Cols: Telegram Bot Connection + Exchange Fees & API Keys */}
      <form
        onSubmit={handleSaveAllSettings}
        className="space-y-6 xl:col-span-5"
      >
        {/* Telegram Card */}
        <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-6">
          <div className="flex items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-sky-500/15 p-2.5 text-sky-400">
                <Send className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  گاوصندوق امن تلگرام و Chat ID
                </h3>
                <p className="text-xs text-slate-400">
                  ذخیره رمزنگاری‌شده AES-256-GCM تا شناسه چت شما همواره محفوظ بماند
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setVaultUnlocked((v) => !v)}
              className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
                !vaultUnlocked
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/15 text-amber-300"
              }`}
            >
              {!vaultUnlocked ? (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  <span>محفوظ و قفل</span>
                </>
              ) : (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  <span>آماده ویرایش</span>
                </>
              )}
            </button>
          </div>

          <div className="mt-4 space-y-3.5 text-xs">
            <div>
              <label className="block font-medium text-slate-300">
                شناسه چت یا کانال (Chat ID)
                {config.telegramChatIdMasked && (
                  <span
                    className="font-num mr-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] font-bold text-emerald-300"
                    dir="ltr"
                  >
                    🔒 {config.telegramChatIdMasked}
                  </span>
                )}
              </label>
              <input
                type="password"
                dir="ltr"
                disabled={!vaultUnlocked}
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
                placeholder={
                  config.hasTelegramChatId
                    ? vaultUnlocked
                      ? "شناسه چت جدید را وارد کنید (خالی = حفظ شناسه قبلی)"
                      : "🔒 شناسه چت شما در گاوصندوق سرور محفوظ است (برای تغییر قفل را باز کنید)"
                    : "شناسه چت (مثلاً 123456789) را وارد کنید..."
                }
                className="font-num mt-1.5 w-full rounded-xl border border-slate-700/80 bg-[#070B14] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-70"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-300">
                توکن ربات تلگرام (BotFather Token)
                {config.telegramBotTokenMasked && (
                  <span
                    className="font-num mr-2 rounded bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-bold text-sky-300"
                    dir="ltr"
                  >
                    🔒 {config.telegramBotTokenMasked}
                  </span>
                )}
              </label>
              <input
                type="password"
                dir="ltr"
                disabled={!vaultUnlocked}
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder={
                  config.hasTelegramBotToken
                    ? vaultUnlocked
                      ? "توکن جدید ربات (خالی = حفظ توکن قبلی)"
                      : "🔒 توکن ربات در گاوصندوق سرور محفوظ است"
                    : "123456789:ABCdefGHIjklMNOpqrsTUVwxyz..."
                }
                className="font-num mt-1.5 w-full rounded-xl border border-slate-700/80 bg-[#070B14] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none disabled:cursor-not-allowed disabled:opacity-70"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 pt-1 text-slate-300">
              <input
                type="checkbox"
                checked={telegramAutoSend}
                onChange={(e) => setTelegramAutoSend(e.target.checked)}
                className="accent-sky-500"
              />
              <span>ارسال خودکار گزارش پس از هر شبیه‌سازی PAPER</span>
            </label>

            {tgVerifyStatus && (
              <div
                className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                  tgVerifyStatus.ok
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                    : "border-rose-500/40 bg-rose-500/10 text-rose-300"
                }`}
              >
                {tgVerifyStatus.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                )}
                <span>{tgVerifyStatus.text}</span>
              </div>
            )}

            <button
              type="button"
              disabled={verifyingTg}
              onClick={handleVerifyTelegram}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 font-bold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {verifyingTg
                  ? "در حال استعلام از api.telegram.org..."
                  : "تست اتصال واقعی و ارسال پیام آزمایشی"}
              </span>
            </button>
            <p className="text-[11px] leading-5 text-slate-400">
              مسیر فعلی GitHub Actions ممکن است تا ۵ دقیقه تأخیر داشته باشد. برای پاسخ فوری دکمه‌ها، secret امن وبهوک باید روی سرور تنظیم شده باشد.
            </p>
            <button
              type="button"
              disabled={registeringTgWebhook || verifyingTg}
              onClick={handleRegisterTelegramWebhook}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 py-2.5 font-bold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {registeringTgWebhook
                  ? "در حال فعال‌سازی پاسخ فوری..."
                  : "فعال‌سازی پاسخ فوری دکمه‌های تلگرام"}
              </span>
            </button>
          </div>
        </div>

        {/* Exchange Fees, Thresholds & API Credentials */}
        <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-6">
          <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
            <div className="rounded-xl bg-amber-500/15 p-2.5 text-amber-400">
              <Sliders className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">
                کارمزدها، حد سود و کلیدهای API صرافی‌ها
              </h3>
              <p className="text-xs text-slate-400">
                تنظیم دقیق نرخ کارمزد سطح کاربری والکس و نوبیتکس
              </p>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            <div>
              <label className="text-slate-400">کارمزد تومانی والکس (%)</label>
              <input
                type="number"
                step="0.01"
                dir="ltr"
                value={wallexIrtFee}
                onChange={(e) => setWallexIrtFee(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400">کارمزد تتری والکس (%)</label>
              <input
                type="number"
                step="0.01"
                dir="ltr"
                value={wallexUsdtFee}
                onChange={(e) => setWallexUsdtFee(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400">کارمزد تومانی نوبیتکس (%)</label>
              <input
                type="number"
                step="0.01"
                dir="ltr"
                value={nobitexIrtFee}
                onChange={(e) => setNobitexIrtFee(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400">کارمزد تتری نوبیتکس (%)</label>
              <input
                type="number"
                step="0.01"
                dir="ltr"
                value={nobitexUsdtFee}
                onChange={(e) => setNobitexUsdtFee(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400">حداقل سود ربات خودکار (%)</label>
              <input
                type="number"
                step="0.02"
                dir="ltr"
                value={minNetProfitPct}
                onChange={(e) => setMinNetProfitPct(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400">سقف اسلیپیج مجاز (%)</label>
              <input
                type="number"
                step="0.01"
                dir="ltr"
                value={maxSlippagePct}
                onChange={(e) => setMaxSlippagePct(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400">سقف ضرر روزانه (تومان)</label>
              <input
                type="number"
                step="50000"
                dir="ltr"
                value={dailyMaxLossIrt}
                onChange={(e) => setDailyMaxLossIrt(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="text-slate-400">سقف سرمایه هر پله (تومان)</label>
              <input
                type="number"
                step="5000000"
                dir="ltr"
                value={maxOrderCapitalIrt}
                onChange={(e) => setMaxOrderCapitalIrt(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
            <div className="col-span-2">
              <label className="text-slate-400">
                فاصله تنفس ربات خودکار بین دو سفارش (ثانیه)
              </label>
              <input
                type="number"
                min={2}
                max={300}
                dir="ltr"
                value={cooldownSeconds}
                onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>
          </div>

          {/* Exchange API Keys are not used while LIVE execution is locked. */}
          <div className="mt-4 space-y-3 border-t border-slate-800 pt-4 text-xs">
            <div className="flex items-center gap-1.5 font-bold text-amber-200">
              <KeyRound className="h-3.5 w-3.5 text-amber-400" />
              <span>⛔ ورود و آزمون کلید API غیرفعال است</span>
            </div>
            <p className="leading-5 text-amber-100/80">ارسال سفارش LIVE، آزمون اتصال احرازشده و ورود کلید جدید از این صفحه قفل است. افزونهٔ موجودی جداگانه فقط read-only است. اگر قبلاً کلید معامله/برداشت ذخیره کرده‌اید، از پنل صرافی آن را لغو کنید.</p>

            <div>
              <label className="text-slate-400">
                کلید API والکس{" "}
                {config.hasWallexApiKey && (
                  <span className="font-num text-emerald-400" dir="ltr">
                    (🔒 {config.wallexApiKeyMasked})
                  </span>
                )}
              </label>
              <input
                type="password"
                dir="ltr"
                disabled
                value={wallexApiKey}
                onChange={(e) => setWallexApiKey(e.target.value)}
                placeholder={
                  config.hasWallexApiKey
                    ? "محفوظ در سرور — فقط در صورت تغییر کلید جدید وارد کنید"
                    : "Wallex X-API-Key..."
                }
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>

            <div>
              <label className="text-slate-400">
                توکن API نوبیتکس{" "}
                {config.hasNobitexApiToken && (
                  <span className="font-num text-emerald-400" dir="ltr">
                    (🔒 {config.nobitexApiTokenMasked})
                  </span>
                )}
              </label>
              <input
                type="password"
                dir="ltr"
                disabled
                value={nobitexApiToken}
                onChange={(e) => setNobitexApiToken(e.target.value)}
                placeholder={
                  config.hasNobitexApiToken
                    ? "محفوظ در سرور — فقط در صورت تغییر توکن جدید وارد کنید"
                    : "Nobitex Authorization Token..."
                }
                className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#070B14] px-3 py-2 text-white"
              />
            </div>


            <button
              type="button"
              disabled
              aria-label="Exchange API testing is disabled"
              className="w-full cursor-not-allowed rounded-xl border border-slate-700 bg-slate-800/50 py-2 font-bold text-slate-500"
            >
              تست اتصال زنده و همگام‌سازی کیف‌پول غیرفعال است
            </button>
          </div>

          <button
            type="submit"
            disabled={savingCfg}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-xs font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>
              {savingCfg ? "در حال ذخیره‌سازی..." : "ذخیره کامل تنظیمات Arbix Pro"}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
