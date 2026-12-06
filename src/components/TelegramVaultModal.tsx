"use client";

import React, { useState } from "react";
import {
  X,
  Lock,
  Unlock,
  ShieldCheck,
  Send,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
} from "lucide-react";
import { SafeArbixConfig } from "@/lib/workspace-data";

interface TelegramVaultModalProps {
  config: SafeArbixConfig;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export function TelegramVaultModal({
  config,
  onClose,
  onSaved,
  onShowToast,
}: TelegramVaultModalProps) {
  const [vaultUnlocked, setVaultUnlocked] = useState<boolean>(
    !config.telegramVaultLocked
  );
  const [newChatId, setNewChatId] = useState<string>("");
  const [newBotToken, setNewBotToken] = useState<string>("");
  const [showChatInput, setShowChatInput] = useState<boolean>(false);
  const [autoSend, setAutoSend] = useState<boolean>(config.telegramAutoSend);
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  async function handleToggleLockState() {
    const nextLocked = vaultUnlocked; // if currently unlocked -> lock it, else unlock
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          telegramVaultLocked: nextLocked,
          unlockVault: !nextLocked,
        }),
      });
      if (res.ok) {
        setVaultUnlocked(!nextLocked);
        await onSaved();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveAndLock(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    try {
      const payload: Record<string, unknown> = {
        unlockVault: true,
        lockAfterSave: true,
        telegramVaultLocked: true,
        telegramAutoSend: autoSend,
      };
      if (newChatId.trim()) {
        payload.telegramChatId = newChatId.trim();
      }
      if (newBotToken.trim()) {
        payload.telegramBotToken = newBotToken.trim();
      }

      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setStatusMsg({
          ok: false,
          text: json.error || "خطا در ذخیره‌سازی گاوصندوق تلگرام",
        });
        return;
      }

      setNewChatId("");
      setNewBotToken("");
      setVaultUnlocked(false);
      await onSaved();
      setStatusMsg({
        ok: true,
        text: "شناسه چت (Chat ID) و تنظیمات با رمزنگاری AES-256-GCM ذخیره و قفل شد تا کاملاً محفوظ بماند.",
      });
      onShowToast("🔐 اطلاعات ربات و Chat ID در گاوصندوق رمزنگاری و قفل شد.");
    } finally {
      setBusy(false);
    }
  }

  async function handleTestDelivery() {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "verify",
          botToken: newBotToken.trim(),
          chatId: newChatId.trim(),
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setStatusMsg({
          ok: true,
          text: json.testMessageSent
            ? `اتصال برقرار است! پیام تایید به شناسه چت محفوظ (${
                json.maskedChatId || config.telegramChatIdMasked
              }) در تلگرام ارسال شد.`
            : `ربات @${json.botUsername} شناسایی شد. لطفاً Chat ID را نیز ثبت نمایید.`,
        });
        await onSaved();
      } else {
        setStatusMsg({
          ok: false,
          text: json.error || "خطا در ارسال پیام تست به تلگرام",
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleAutoDetectChatId() {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "auto_detect_chat_id",
          unlockVault: true,
          botToken: newBotToken.trim(),
        }),
      });
      const json = await res.json();
      if (json.ok) {
        setNewChatId("");
        setVaultUnlocked(false);
        await onSaved();
        setStatusMsg({
          ok: true,
          text: `شناسه چت شما (${json.maskedChatId} — ${json.chatTitle}) به‌صورت خودکار شناسایی، رمزنگاری و قفل شد!`,
        });
        onShowToast(`🔐 Chat ID شما (${json.maskedChatId}) شناسایی و قفل شد.`);
      } else {
        setStatusMsg({
          ok: false,
          text: json.error || "شناسه چت در پیام‌های اخیر ربات یافت نشد.",
        });
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-800 bg-[#0B1220] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 bg-[#121C2E] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-white sm:text-base">
                گاوصندوق امن تلگرام و حفاظت از Chat ID
              </h2>
              <p className="text-[11px] text-slate-400">
                رمزنگاری سروری AES-256-GCM • عدم نمایش متن خام در مرورگر • لیست سفید دستورات
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-700/80 bg-slate-800/60 p-1.5 text-slate-400 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSaveAndLock} className="space-y-4 p-5 text-xs">
          {/* Current Protected Vault Status */}
          <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="text-slate-400">شناسه چت محفوظ (Chat ID):</span>
                  {config.hasTelegramChatId ? (
                    <span
                      className="font-num rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 font-bold text-emerald-300"
                      dir="ltr"
                    >
                      🔒 {config.telegramChatIdMasked}
                    </span>
                  ) : (
                    <span className="text-amber-300">ثبت نشده</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-slate-400">توکن ربات (Bot Token):</span>
                  {config.hasTelegramBotToken ? (
                    <span
                      className="font-num rounded-md border border-sky-500/30 bg-sky-500/15 px-2 py-0.5 font-bold text-sky-300"
                      dir="ltr"
                    >
                      🔒 {config.telegramBotTokenMasked}
                    </span>
                  ) : (
                    <span className="text-amber-300">ثبت نشده</span>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleToggleLockState}
                className={`flex items-center gap-1.5 rounded-xl border px-3 py-2 font-bold transition ${
                  !vaultUnlocked
                    ? "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                    : "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                }`}
              >
                {!vaultUnlocked ? (
                  <>
                    <Unlock className="h-3.5 w-3.5" />
                    <span>باز کردن قفل جهت تغییر</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-3.5 w-3.5" />
                    <span>قفل کردن فوری</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Inputs (Enabled when unlocked, read-only protected when locked) */}
          <div
            className={`space-y-3.5 rounded-xl border p-4 transition ${
              vaultUnlocked
                ? "border-sky-500/40 bg-[#0F172A]/80"
                : "border-slate-800/70 bg-[#090E19]/60 opacity-75"
            }`}
          >
            <div>
              <label className="block font-semibold text-slate-200">
                ثبت یا تغییر شناسه چت تلگرام (Chat ID)
              </label>
              <p className="mt-0.5 text-[11px] text-slate-400">
                اگر قبلاً تنظیم کرده‌اید و نمی‌خواهید تغییر کند، خالی بگذارید تا مقدار قبلی محفوظ بماند.
              </p>
              <div className="relative mt-2">
                <input
                  type={showChatInput ? "text" : "password"}
                  dir="ltr"
                  disabled={!vaultUnlocked || busy}
                  value={newChatId}
                  onChange={(e) => setNewChatId(e.target.value)}
                  placeholder={
                    config.hasTelegramChatId
                      ? `محفوظ در سرور (${config.telegramChatIdMasked}) — برای جایگزینی وارد کنید`
                      : "شناسه عددی چت (مثلاً 123456789) را وارد کنید..."
                  }
                  className="font-num w-full rounded-xl border border-slate-700 bg-[#070B14] py-2.5 pr-3.5 pl-10 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none disabled:cursor-not-allowed"
                />
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={() => setShowChatInput((v) => !v)}
                  className="absolute left-3 top-2.5 text-slate-400 hover:text-white"
                  title={showChatInput ? "مخفی کردن" : "نمایش هنگام تایپ"}
                >
                  {showChatInput ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-slate-200">
                توکن ربات تلگرام (اختیاری — در صورت نیاز به تغییر ربات)
              </label>
              <input
                type="password"
                dir="ltr"
                disabled={!vaultUnlocked || busy}
                value={newBotToken}
                onChange={(e) => setNewBotToken(e.target.value)}
                placeholder={
                  config.hasTelegramBotToken
                    ? `محفوظ در سرور (${config.telegramBotTokenMasked}) — خالی بگذارید تا حفظ شود`
                    : "123456789:ABCdefGHIjklMNO..."
                }
                className="font-num mt-1.5 w-full rounded-xl border border-slate-700 bg-[#070B14] px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none disabled:cursor-not-allowed"
              />
            </div>

            {vaultUnlocked && (
              <button
                type="button"
                disabled={busy}
                onClick={handleAutoDetectChatId}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-indigo-500/40 bg-indigo-500/15 py-2 font-bold text-indigo-200 transition hover:bg-indigo-500/25 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  تشخیص خودکار Chat ID از آخرین پیام ارسالی شما به ربات و قفل آن
                </span>
              </button>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-slate-300">
            <input
              type="checkbox"
              checked={autoSend}
              onChange={(e) => setAutoSend(e.target.checked)}
              className="accent-emerald-500"
            />
            <span>
              ارسال خودکار گزارش‌های اجرای آربیتراژ (`FILLED`) فقط به این Chat ID مجاز
            </span>
          </label>

          {statusMsg && (
            <div
              className={`flex items-start gap-2 rounded-xl border p-3 ${
                statusMsg.ok
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-rose-500/40 bg-rose-500/10 text-rose-300"
              }`}
            >
              {statusMsg.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span>{statusMsg.text}</span>
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-800 pt-3">
            <button
              type="button"
              disabled={busy}
              onClick={handleTestDelivery}
              className="flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2.5 font-bold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>ارسال پیام تست تلگرام</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-700 bg-slate-800/70 px-3.5 py-2.5 font-semibold text-slate-300 hover:bg-slate-800"
              >
                بستن
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-50"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>ذخیره امن و قفل گاوصندوق</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
