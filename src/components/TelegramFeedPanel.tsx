"use client";

import React, { useState } from "react";
import {
  Send,
  Copy,
  Check,
  Lock,
  Unlock,
  CheckCheck,
  AlertCircle,
  Sparkles,
  Terminal,
  BarChart3,
} from "lucide-react";
import { TelegramMessageRow } from "@/db/schema";
import { formatTimeAgoFa } from "@/lib/format";

interface TelegramFeedPanelProps {
  messages: TelegramMessageRow[];
  hasTelegramCredentials: boolean;
  chatIdMasked: string;
  vaultLocked: boolean;
  onOpenVaultModal: () => void;
  onRefresh: () => Promise<void>;
}

const QUICK_COMMANDS = [
  { cmd: "/menu", label: "/menu پنل شیشه‌ای" },
  { cmd: "/exec", label: "/exec اجرای بهترین" },
  { cmd: "/cap min", label: "/cap min کمترین" },
  { cmd: "/compound", label: "/compound رشد مرکب" },
  { cmd: "/vault", label: "/vault گاوصندوق" },
  { cmd: "/pnl", label: "/pnl بیلان" },
  { cmd: "/wallets", label: "/wallets کیف‌پول" },
];

export function TelegramFeedPanel({
  messages,
  hasTelegramCredentials,
  chatIdMasked,
  vaultLocked,
  onOpenVaultModal,
  onRefresh,
}: TelegramFeedPanelProps) {
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [busyCmd, setBusyCmd] = useState<string | null>(null);
  const [commandInput, setCommandInput] = useState<string>("");

  async function handleCopy(id: number, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleSendSampleReport() {
    setBusyCmd("sample");
    try {
      await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "send_sample_ltc" }),
      });
      await onRefresh();
    } finally {
      setBusyCmd(null);
    }
  }

  async function handleRunBotCommand(cmdText: string) {
    const clean = cmdText.trim();
    if (!clean) return;
    setBusyCmd(clean);
    try {
      await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bot_command", command: clean }),
      });
      setCommandInput("");
      await onRefresh();
    } finally {
      setBusyCmd(null);
    }
  }

  return (
    <aside className="flex flex-col rounded-2xl border border-slate-800/90 bg-[#0E1621] shadow-xl">
      {/* Telegram Bot Header */}
      <div className="flex items-center justify-between rounded-t-2xl border-b border-slate-800/90 bg-[#17212B] px-4 py-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-full bg-sky-500 text-white shadow-md shadow-sky-500/25">
            <Send className="h-4 w-4 -translate-x-0.5 translate-y-0.5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold text-white">Arbix Pro Bot</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  hasTelegramCredentials
                    ? "border border-emerald-500/30 bg-emerald-500/20 text-emerald-300"
                    : "border border-sky-500/30 bg-sky-500/15 text-sky-300"
                }`}
              >
                {hasTelegramCredentials
                  ? "متصل به API تلگرام"
                  : "کنسول تعاملی ربات"}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
              {hasTelegramCredentials ? (
                <>
                  <span>شناسه محفوظ:</span>
                  <span
                    className="font-num rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10.5px] font-bold text-emerald-300"
                    dir="ltr"
                  >
                    🔒 {chatIdMasked}
                  </span>
                </>
              ) : (
                <span>ارسال گزارش‌های PAPER و اجرای دستورات ربات</span>
              )}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenVaultModal}
          title="گاوصندوق امن تنظیم و قفل Chat ID تلگرام"
          className={`flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition ${
            vaultLocked
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
              : "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
          }`}
        >
          {vaultLocked ? (
            <Lock className="h-3.5 w-3.5" />
          ) : (
            <Unlock className="h-3.5 w-3.5" />
          )}
          <span>Chat ID</span>
        </button>
      </div>

      {/* Sub-bar Actions & Quick Slash Commands */}
      <div className="space-y-2 border-b border-slate-800/70 bg-[#131C27] px-3.5 py-2.5 text-[11px]">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={busyCmd !== null}
            onClick={() => handleRunBotCommand("/pnl")}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-1.5 font-bold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>ارسال بیلان سود/زیان</span>
          </button>

          <button
            type="button"
            disabled={busyCmd !== null}
            onClick={() => handleRunBotCommand("/menu")}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/15 px-2.5 py-1.5 font-bold text-sky-300 transition hover:bg-sky-500/25 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>ارسال پنل شیشه‌ای به تلگرام</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {QUICK_COMMANDS.map((item) => (
            <button
              key={item.cmd}
              type="button"
              disabled={busyCmd !== null}
              onClick={() => handleRunBotCommand(item.cmd)}
              className="font-num rounded-md border border-slate-700/80 bg-[#0E1621] px-2 py-0.5 text-[10.5px] font-semibold text-slate-300 transition hover:border-sky-500/50 hover:text-sky-300 disabled:opacity-50"
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* Chat Messages Stream */}
      <div className="max-h-[540px] space-y-3 overflow-y-auto bg-[#0E1621] p-3.5">
        {messages.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-400">
            هنوز گزارشی ثبت نشده است. یک فرصت مثلثی یا دوطرفه را اجرا کنید.
          </div>
        ) : (
          messages.map((msg) => {
            const isCopied = copiedId === msg.id;
            return (
              <div
                key={msg.id}
                className="group relative rounded-2xl rounded-tr-sm border border-[#243447] bg-[#182533] p-3.5 text-xs leading-relaxed text-slate-100 shadow-sm transition hover:border-sky-500/40"
              >
                <pre className="whitespace-pre-wrap break-words font-sans text-[12.5px] leading-6 text-slate-100">
                  {msg.messageText}
                </pre>

                <div className="mt-2.5 flex items-center justify-between border-t border-slate-700/50 pt-2 text-[10.5px] text-slate-400">
                  <button
                    type="button"
                    onClick={() => handleCopy(msg.id, msg.messageText)}
                    className="flex items-center gap-1 rounded bg-[#0E1621]/70 px-2 py-0.5 text-slate-300 transition hover:bg-sky-500/20 hover:text-sky-300"
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-400" />
                        <span className="text-emerald-300">کپی شد</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>کپی متن گزارش</span>
                      </>
                    )}
                  </button>

                  <div className="flex items-center gap-1.5">
                    <span>{formatTimeAgoFa(msg.createdAt)}</span>
                    {msg.deliveryStatus === "SENT" ? (
                      <span
                        className="inline-flex items-center gap-0.5 text-emerald-400"
                        title="ارسال‌شده به سرور تلگرام"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                      </span>
                    ) : msg.deliveryStatus === "FAILED" ? (
                      <span
                        className="inline-flex items-center gap-0.5 text-rose-400"
                        title={msg.errorDetail ?? "خطا در ارسال به تلگرام"}
                      >
                        <AlertCircle className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span
                        className="inline-flex items-center gap-0.5 text-sky-400"
                        title="ثبت‌شده در کنسول تلگرام"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Interactive Bot Command Input Bar */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleRunBotCommand(commandInput);
        }}
        className="flex items-center gap-2 rounded-b-2xl border-t border-slate-800/90 bg-[#17212B] p-3"
      >
        <div className="relative flex-1">
          <Terminal className="pointer-events-none absolute right-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            dir="ltr"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder="/status, /pnl, /paper, /live, /kill..."
            className="font-num w-full rounded-xl border border-slate-700/80 bg-[#0E1621] py-2 pr-8 pl-3 text-xs text-white placeholder:text-slate-500 focus:border-sky-500 focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={busyCmd !== null || !commandInput.trim()}
          className="flex items-center gap-1 rounded-xl bg-sky-500 px-3.5 py-2 text-xs font-extrabold text-white transition hover:bg-sky-400 disabled:opacity-40"
        >
          <Send className="h-3.5 w-3.5" />
          <span>ارسال</span>
        </button>
      </form>
    </aside>
  );
}
