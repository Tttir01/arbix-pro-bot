"use client";

import React, { useState, useEffect } from "react";
import {
  Smartphone,
  Download,
  Send,
  Zap,
  CheckCircle2,
  ExternalLink,
  Copy,
  Check,
  Sparkles,
  Monitor,
  HelpCircle,
} from "lucide-react";
import { SafeArbixConfig } from "@/lib/workspace-data";
import { ArbixOpportunity } from "@/lib/arbitrage-engine";
import { formatInt, formatSignedInt, formatSignedPct } from "@/lib/format";
import { CloudOneClickDeployer } from "./CloudOneClickDeployer";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface MobileQuickWizardProps {
  config: SafeArbixConfig;
  bestOpportunity?: ArbixOpportunity;
  onExecuteSample: (opp: ArbixOpportunity) => Promise<void>;
  onSwitchMode: (mode: "PAPER" | "LIVE") => Promise<void>;
  onOpenVaultModal: () => void;
  onRefresh: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

export function MobileQuickWizard({
  config,
  bestOpportunity,
  onExecuteSample,
  onSwitchMode,
  onOpenVaultModal,
  onRefresh,
  onShowToast,
}: MobileQuickWizardProps) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [showManualInstallHint, setShowManualInstallHint] = useState(false);
  const [isStandalone, setIsStandalone] = useState(false);

  const [botInfo, setBotInfo] = useState<{
    username?: string;
    deepLink?: string;
  } | null>(null);
  const [sendingMenu, setSendingMenu] = useState(false);
  const [runningTestTrade, setRunningTestTrade] = useState(false);
  const [showLiveHelp, setShowLiveHelp] = useState(false);
  const [copiedTermux, setCopiedTermux] = useState(false);
  const [originUrl, setOriginUrl] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    // Read browser-only values after hydration to avoid server/client markup drift.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOriginUrl(window.location.origin);

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone ===
        true;
    setIsStandalone(standalone);

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);

    fetch("/api/telegram/bot-link", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j.ok && j.deepLink) {
          setBotInfo({ username: j.username, deepLink: j.deepLink });
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener("beforeinstallprompt", handler);
    };
  }, []);

  async function handleInstallPwaClick() {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setDeferredPrompt(null);
        onShowToast("✅ اپلیکیشن Arbix Pro به صفحه اصلی گوشی شما اضافه شد!");
      }
      return;
    }
    setShowManualInstallHint((v) => !v);
  }

  async function handleOpenTelegramAndSendMenu() {
    setSendingMenu(true);
    try {
      await fetch("/api/telegram", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bot_command", command: "/menu" }),
      });
      await onRefresh();
      onShowToast("🎛 منوی دکمه‌های شیشه‌ای به تلگرام شما ارسال شد!");
      if (botInfo?.deepLink) {
        window.open(botInfo.deepLink, "_blank", "noopener,noreferrer");
      }
    } finally {
      setSendingMenu(false);
    }
  }

  async function handleInstantPaperStart() {
    setRunningTestTrade(true);
    try {
      if (config.tradingMode !== "PAPER") {
        await onSwitchMode("PAPER");
      }
      if (bestOpportunity) {
        await onExecuteSample(bestOpportunity);
      } else {
        await fetch("/api/telegram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "send_sample_ltc" }),
        });
        await onRefresh();
        onShowToast("✅ گزارش تست اجرا شد و به تلگرام شما ارسال گردید!");
      }
    } finally {
      setRunningTestTrade(false);
    }
  }

  const termuxOneLiner = originUrl
    ? `curl -fsSL ${originUrl}/api/bridge/termux | bash`
    : "";

  async function handleCopyTermux() {
    if (!termuxOneLiner) return;
    await navigator.clipboard.writeText(termuxOneLiner);
    setCopiedTermux(true);
    setTimeout(() => setCopiedTermux(false), 2500);
    onShowToast("دستور خودکار Termux کپی شد.");
  }

  return (
    <section className="space-y-4">
      {/* Main Hero Card */}
      <div className="rounded-2xl border border-emerald-500/40 bg-gradient-to-b from-[#0E1B2E] to-[#0B1220] p-5 shadow-xl">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25">
            <Smartphone className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-white sm:text-lg">
              راه‌اندازی فوق‌ساده در گوشی موبایل (در ۳ لمس — بدون کدنویسی)
            </h2>
            <p className="mt-1 text-xs leading-6 text-slate-300">
              نیازی به دانلود فایل‌های سنگین یا درگیری با دستورات پیچیده نیست. همین ۳ دکمه را به ترتیب لمس کنید تا برنامه روی گوشی و تلگرام شما آماده به کار شود:
            </p>
          </div>
        </div>

        {/* 3 Big Touch Steps */}
        <div className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* STEP 1: Install on Phone Home Screen */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#070B14] p-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-extrabold text-emerald-300">
                  قدم اول
                </span>
                {isStandalone && (
                  <span className="text-xs font-bold text-emerald-400">
                    نصب‌شده ✓
                  </span>
                )}
              </div>
              <h3 className="mt-2.5 text-sm font-extrabold text-white">
                افزودن آیکون برنامه روی صفحه گوشی
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-400">
                بدون دانلود فایل نصبی، برنامه را مثل یک اپلیکیشن مستقل و تمام‌صفحه روی گوشی خود بیاورید.
              </p>

              {showManualInstallHint && (
                <div className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs leading-6 text-emerald-100">
                  ۱) در گوشه بالای مرورگر کروم گوشی روی علامت سه نقطه{" "}
                  <strong>( ⋮ )</strong> بزنید.
                  <br />
                  ۲) گزینه{" "}
                  <strong>Add to Home screen (افزودن به صفحه اصلی / نصب برنامه)</strong>{" "}
                  را لمس کنید.
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleInstallPwaClick}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-xs font-extrabold text-slate-950 shadow-md shadow-emerald-500/20 active:scale-[0.99]"
            >
              <Download className="h-4 w-4" />
              <span>
                {isStandalone
                  ? "اپلیکیشن روی گوشی نصب شده است ✓"
                  : deferredPrompt
                  ? "نصب مستقیم اپلیکیشن روی گوشی"
                  : "نمایش دکمه نصب روی صفحه گوشی"}
              </span>
            </button>
          </div>

          {/* STEP 2: 1-Tap Open in Telegram App */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#070B14] p-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-sky-500/20 px-2.5 py-0.5 text-xs font-extrabold text-sky-300">
                  قدم دوم
                </span>
                {config.hasTelegramCredentials && (
                  <span className="font-num text-[11px] font-bold text-emerald-400" dir="ltr">
                    🔒 {config.telegramChatIdMasked}
                  </span>
                )}
              </div>
              <h3 className="mt-2.5 text-sm font-extrabold text-white">
                کنترل راحت از داخل تلگرام گوشی
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-400">
                کیبورد دکمه‌های شیشه‌ای را به تلگرام بفرستید و مستقیماً داخل اپ تلگرام گوشی با ربات کار کنید.
              </p>
            </div>

            <div className="mt-4 space-y-2">
              {config.hasTelegramCredentials ? (
                <button
                  type="button"
                  disabled={sendingMenu}
                  onClick={handleOpenTelegramAndSendMenu}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 py-3 text-xs font-extrabold text-white shadow-md shadow-sky-500/20 active:scale-[0.99] disabled:opacity-50"
                >
                  <Send className="h-4 w-4" />
                  <span>
                    {sendingMenu
                      ? "در حال ارسال منو..."
                      : botInfo?.username
                      ? `باز کردن @${botInfo.username} در تلگرام`
                      : "ارسال منوی دکمه‌ای به تلگرام شما"}
                  </span>
                  {botInfo?.deepLink && <ExternalLink className="h-3.5 w-3.5" />}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenVaultModal}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 py-3 text-xs font-extrabold text-white"
                >
                  <Send className="h-4 w-4" />
                  <span>ثبت امن Chat ID تلگرام</span>
                </button>
              )}
            </div>
          </div>

          {/* STEP 3: 1-Tap Instant Trade Execution */}
          <div className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-[#070B14] p-4">
            <div>
              <div className="flex items-center justify-between">
                <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-extrabold text-amber-300">
                  قدم سوم
                </span>
                <span className="font-num text-[11px] font-bold text-slate-300">
                  سرمایه: {formatInt(config.defaultCapitalIrt)} ت
                </span>
              </div>
              <h3 className="mt-2.5 text-sm font-extrabold text-white">
                تست اولین معامله با یک لمس!
              </h3>
              <p className="mt-1 text-xs leading-5 text-slate-400">
                همین الان بدون نیاز به هیچ برنامه‌ای، بهترین سیگنال زنده بازار را در حالت تستی اجرا کنید و گزارش آن را در تلگرام ببینید:
              </p>
              {bestOpportunity && (
                <div className="mt-2 rounded-lg border border-slate-800 bg-[#0C1322] px-3 py-1.5 text-[11px]">
                  <span className="text-slate-400">بهترین سیگنال الان: </span>
                  <strong className="font-num text-emerald-400" dir="ltr">
                    {bestOpportunity.coin} ({formatSignedInt(bestOpportunity.netProfitIrt)} ت |{" "}
                    {formatSignedPct(bestOpportunity.netProfitPct)})
                  </strong>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={runningTestTrade}
              onClick={handleInstantPaperStart}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-400 py-3 text-xs font-extrabold text-slate-950 shadow-md shadow-amber-400/20 active:scale-[0.99] disabled:opacity-50"
            >
              <Zap className="h-4 w-4" />
              <span>
                {runningTestTrade
                  ? "در حال اجرا و ارسال به تلگرام..."
                  : "اجرای فوری اولین معامله + گزارش تلگرام"}
              </span>
            </button>
          </div>
        </div>

        {/* Why Real Exchange Mode (LIVE) needs Iran IP — Simple Collapsible Accordion */}
        <div className="mt-4 rounded-xl border border-slate-800 bg-[#070B14]/90 p-3.5">
          <button
            type="button"
            onClick={() => setShowLiveHelp((v) => !v)}
            className="flex w-full items-center justify-between text-right text-xs font-bold text-sky-300"
          >
            <span className="flex items-center gap-2">
              <HelpCircle className="h-4 w-4 shrink-0 text-amber-400" />
              <span>
                چرا قبلاً در گوشی خطا داد یا کار نکرد؟ (راهنمای ساده اتصال به حساب واقعی والکس/نوبیتکس)
              </span>
            </span>
            <span>{showLiveHelp ? "بستن ▲" : "مشاهده راهکار ▼"}</span>
          </button>

          {showLiveHelp && (
            <div className="mt-3 space-y-3 border-t border-slate-800 pt-3 text-xs leading-6 text-slate-300">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-amber-100">
                <strong>علت اصلی مشکل روی گوشی چه بود؟</strong>
                <ul className="mt-1 list-disc pr-4 space-y-1">
                  <li>
                    قبلاً حالت ربات روی <strong>«واقعی (LIVE)»</strong> مانده بود؛ سایت والکس و نوبیتکس اتصال مستقیم از سرور خارجی را مسدود می‌کنند، بنابراین وقتی روی گوشی دکمه اجرا را می‌زدید با خطای فایروال متوقف می‌شد! اکنون حالت پیش‌فرض روی{" "}
                    <strong>«کاغذی (PAPER)»</strong> قرار گرفت تا بدون هیچ خطایی روی گوشی کار کند.
                  </li>
                  <li>
                    همچنین اگر برنامه <strong>Termux</strong> را از «گوگل‌پلی» دانلود کرده باشید، نسخه گوگل‌پلی قدیمی و خراب است و دستورها در آن خطا می‌دهند!
                  </li>
                </ul>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* Easy Method A: PC Bridge + Phone Control */}
                <div className="rounded-xl border border-emerald-500/30 bg-[#0C1322] p-3.5">
                  <div className="flex items-center gap-2 font-extrabold text-emerald-300">
                    <Monitor className="h-4 w-4" />
                    <span>روش ۱ (راحت‌ترین راه بدون درگیری با گوشی):</span>
                  </div>
                  <p className="mt-1.5 text-slate-300">
                    اگر در خانه کامپیوتر یا لپ‌تاپ ویندوزی دارید، فایل زیر را روی ویندوز دانلود و فقط <strong>دابل‌کلیک</strong> کنید (بدون تایپ هیچ دستوری!). بعد با خیال راحت روی مبل بنشینید و با <strong>گوشی اندروید خود در تلگرام یا مرورگر</strong> معاملات واقعی انجام دهید:
                  </p>
                  <a
                    href="/api/bridge/windows-bat"
                    download="Arbix-Start-Iran-Bridge.bat"
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 font-extrabold text-slate-950"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>دانلود فایل دابل‌کلیکی ویندوز (.bat)</span>
                  </a>
                </div>

                {/* Easy Method B: Proper Termux APK on Android */}
                <div className="rounded-xl border border-sky-500/30 bg-[#0C1322] p-3.5">
                  <div className="flex items-center gap-2 font-extrabold text-sky-300">
                    <Sparkles className="h-4 w-4" />
                    <span>روش ۲ (فقط با خودِ گوشی اندروید بدون کامپیوتر):</span>
                  </div>
                  <p className="mt-1.5 text-slate-300">
                    ۱) نسخه سالم <strong>Termux</strong> را از گیت‌هاب رسمی (نه گوگل‌پلی) نصب کنید:{" "}
                    <a
                      href="https://github.com/termux/termux-app/releases/latest"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-sky-300 font-bold"
                    >
                      لینک مستقیم گیت‌هاب Termux
                    </a>
                    <br />
                    ۲) فیلترشکن گوشی را خاموش کنید و دستور اصلاح‌شده زیر را در Termux پیست کنید:
                  </p>
                  <button
                    type="button"
                    onClick={handleCopyTermux}
                    className="mt-2.5 flex w-full items-center justify-between rounded-xl border border-slate-700 bg-[#070B14] px-3 py-2 font-num text-[11px] text-emerald-300"
                    dir="ltr"
                  >
                    <span className="truncate">{termuxOneLiner}</span>
                    <span className="ml-2 shrink-0 rounded bg-slate-800 px-2 py-0.5 font-sans text-white">
                      {copiedTermux ? (
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <Check className="h-3 w-3" /> کپی شد
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <Copy className="h-3 w-3" /> کپی
                        </span>
                      )}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Render.com + Koyeb.com Auto-Deployer & Android Kiwi Browser Extension */}
      <CloudOneClickDeployer />
    </section>
  );
}
