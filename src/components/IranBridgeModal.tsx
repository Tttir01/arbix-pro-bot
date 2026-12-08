"use client";

import React, { useState, useEffect } from "react";
import {
  X,
  Download,
  Terminal,
  Copy,
  Check,
  Radio,
  Save,
  ShieldCheck,
  Server,
  Send,
  Gift,
  Smartphone,
} from "lucide-react";
import { SafeArbixConfig } from "@/lib/workspace-data";
import { CloudOneClickDeployer } from "./CloudOneClickDeployer";

interface IranBridgeModalProps {
  config: SafeArbixConfig;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onShowToast: (msg: string) => void;
}

const CLOUDFLARE_WORKER_SNIPPET = `export default {
  async fetch(request) {
    const url = new URL(request.url);
    url.hostname = "api.telegram.org";
    return fetch(new Request(url.toString(), request));
  }
};`;

export function IranBridgeModal({
  config,
  onClose,
  onSaved,
  onShowToast,
}: IranBridgeModalProps) {
  const [tab, setTab] = useState<"free" | "vps" | "gateway" | "bridge">("free");
  const [originUrl, setOriginUrl] = useState<string>("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [wallexUrl, setWallexUrl] = useState(config.wallexBaseUrl);
  const [nobitexUrl, setNobitexUrl] = useState(config.nobitexBaseUrl);
  const [telegramApiUrl, setTelegramApiUrl] = useState(
    config.telegramApiBaseUrl
  );
  const [savingUrls, setSavingUrls] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      // Read browser origin after hydration to keep server and client markup aligned.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setOriginUrl(window.location.origin);
    }
  }, []);

  const oneLineInstallCmd = originUrl
    ? `curl -fsSL ${originUrl}/api/deploy/install | sudo bash`
    : "curl -fsSL https://YOUR-PREVIEW-URL/api/deploy/install | sudo bash";

  const termuxInstallCmd = originUrl
    ? `curl -fsSL ${originUrl}/api/bridge/termux | bash`
    : "curl -fsSL https://YOUR-PREVIEW-URL/api/bridge/termux | bash";

  async function copyText(key: string, value: string) {
    await navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2200);
  }

  async function handleSaveGatewayUrls(e: React.FormEvent) {
    e.preventDefault();
    setSavingUrls(true);
    try {
      const res = await fetch("/api/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          wallexBaseUrl: wallexUrl.trim(),
          nobitexBaseUrl: nobitexUrl.trim(),
          telegramApiBaseUrl: telegramApiUrl.trim(),
        }),
      });
      if (res.ok) {
        await onSaved();
        onShowToast(
          "درگاه‌های ارتباطی والکس، نوبیتکس و تلگرام با موفقیت ذخیره شدند."
        );
      }
    } finally {
      setSavingUrls(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-slate-800 bg-[#0B1220] shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-800 bg-[#121C2E] px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-400">
              <Gift className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-white sm:text-base">
                مرکز استقرار سرور رایگان و اتصال مستقیم ایران
              </h2>
              <p className="text-[11px] text-slate-400">
                راه‌اندازی رایگان همیشگی (۰ تومان) + اتصال مستقیم با IP ایران به والکس و نوبیتکس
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

        <div className="space-y-5 p-5 text-xs">
          {/* Sub-Navigation Tabs */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <button
              type="button"
              onClick={() => setTab("free")}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 font-extrabold transition ${
                tab === "free"
                  ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-200"
                  : "border-slate-800 bg-[#070B14] text-slate-400 hover:text-white"
              }`}
            >
              <Gift className="h-3.5 w-3.5" />
              <span>۱. سرور رایگان (۰ ت)</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("bridge")}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 font-bold transition ${
                tab === "bridge"
                  ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                  : "border-slate-800 bg-[#070B14] text-slate-400 hover:text-white"
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>۲. پل رایگان گوشی/PC</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("vps")}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 font-bold transition ${
                tab === "vps"
                  ? "border-sky-500/60 bg-sky-500/20 text-sky-200"
                  : "border-slate-800 bg-[#070B14] text-slate-400 hover:text-white"
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              <span>۳. لینوکس ایران (VPS)</span>
            </button>

            <button
              type="button"
              onClick={() => setTab("gateway")}
              className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 font-bold transition ${
                tab === "gateway"
                  ? "border-indigo-500/60 bg-indigo-500/20 text-indigo-200"
                  : "border-slate-800 bg-[#070B14] text-slate-400 hover:text-white"
              }`}
            >
              <Send className="h-3.5 w-3.5" />
              <span>۴. ورکر تلگرام رایگان</span>
            </button>
          </div>

          {/* TAB 1: 100% FREE CLOUD HOSTING OPTIONS (NO VERCEL / NO SANCTIONS!) */}
          {tab === "free" && (
            <div className="space-y-4">
              {/* Important Notice about Vercel Sanctions */}
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 leading-6 text-amber-100">
                <strong className="text-amber-300">
                  🚫 چرا سایت ورسل (Vercel) اجازه لاگین نمی‌دهد؟
                </strong>{" "}
                سایت خارجی <code>Vercel.com</code> کاربران ایران و شماره‌های `+98` را تحریم و مسدود کرده است!{" "}
                <strong className="text-emerald-300">
                  شما اصلاً نیازی به ورسل یا گیت‌هاب ندارید!
                </strong>{" "}
                همین فایل <strong>ZIP</strong> زیر را دانلود کنید و در سایت ایرانی <strong>لیارا (`Liara.ir`)</strong> فقط با شماره موبایل ایران و کشیدن فایل در مرورگر آپلود کنید:
              </div>

              {/* Download Ready .ZIP Package for Browser Upload */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-[#070B14] p-4">
                <div>
                  <div className="text-sm font-extrabold text-white">
                    دانلود فایل ZIP آماده آپلود با مرورگر (مخصوص گوشی و کامپیوتر)
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    بدون نیاز به ورسل، بدون گیت‌هاب و بدون کدنویسی — ساخت خودکار جداول دیتابیس در اولین اجرا
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href="/api/deploy/zip"
                    download="arbix-pro-iran-browser-upload.zip"
                    className="flex items-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400"
                  >
                    <Download className="h-4 w-4" />
                    <span>دانلود فایل ZIP مرورگر (.zip)</span>
                  </a>
                  <a
                    href="/api/deploy/bundle"
                    download="arbix-pro-iran-server.tar.gz"
                    className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-xs font-bold text-slate-200 hover:bg-slate-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>نسخه لینوکس (.tar.gz)</span>
                  </a>
                </div>
              </div>

              {/* Option A: Iranian Browser Upload (Liara.ir / Chabokan.net) — Zero Sanctions */}
              <div className="space-y-2 rounded-xl border border-slate-800 bg-[#070B14] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-extrabold text-sky-300">
                    روش ۱ (پیشنهادی و بدون تحریم): آپلود مستقیم با مرورگر در لیارا (`Liara.ir`)
                  </span>
                  <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-bold text-emerald-300">
                    ورود با پیامک موبایل ایران • بدون فیلترشکن
                  </span>
                </div>
                <ol className="list-decimal space-y-1.5 pr-4 leading-6 text-slate-300">
                  <li>
                    با گوشی یا کامپیوتر (بدون فیلترشکن) وارد سایت ایرانی{" "}
                    <strong>Liara.ir</strong> (یا <strong>Chabokan.net</strong>) شوید و با شماره موبایل خود ثبت‌نام کنید (اعتبار هدیه شروع رایگان دارد).
                  </li>
                  <li>
                    از منوی دیتابیس، یک <strong>PostgreSQL</strong> بسازید و آدرس اتصال آن را کپی کنید.
                  </li>
                  <li>
                    از منوی برنامه‌ها، یک برنامه <strong>NextJS</strong> بسازید، در بخش «متغیرهای محیطی» مقدار{" "}
                    <code className="font-num text-sky-300">DATABASE_URL</code> را قرار دهید.
                  </li>
                  <li>
                    روی <strong>«استقرار جدید ⬅ آپلود با مرورگر»</strong> بزنید و همان فایل{" "}
                    <code className="font-num text-emerald-300">arbix-pro-iran-browser-upload.zip</code>{" "}
                    را انتخاب کنید تا روی IP ایران بالا بیاید!
                  </li>
                </ol>
              </div>

              {/* Direct Auto-Installer for Render.com, Koyeb.com & Kiwi Browser */}
              <CloudOneClickDeployer />
            </div>
          )}

          {/* TAB 2: FREE ANDROID TERMUX / WINDOWS PC IRAN RELAY */}
          {tab === "bridge" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold text-emerald-300">
                    روش ۱) تبدیل گوشی اندروید در ایران به سرور اجرایی ۲۴ ساعته رایگان (Termux)
                  </span>
                  <span
                    className={`rounded px-2 py-0.5 text-[10.5px] font-bold ${
                      config.iranBridgeOnline
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {config.iranBridgeOnline ? "🟢 پل ایران متصل است" : "⚪️ در انتظار اتصال"}
                  </span>
                </div>
                <p className="leading-6 text-slate-300">
                  بدون خرید هیچ سروری! برنامه رایگان <strong>Termux</strong> را روی گوشی اندروید خود نصب کنید (فیلترشکن گوشی خاموش باشد تا IP ایران داشته باشید) و این دستور تک‌خطی را کپی و اجرا کنید تا گوشی شما ۲۴ ساعته سفارش‌های واقعی را در والکس و نوبیتکس ثبت کند:
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-[#0C1322] p-3">
                  <div
                    className="flex items-center gap-2 overflow-x-auto font-num text-xs text-emerald-300"
                    dir="ltr"
                  >
                    <Terminal className="h-4 w-4 shrink-0 text-slate-400" />
                    <span>{termuxInstallCmd}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText("termux", termuxInstallCmd)}
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-[11px] font-extrabold text-slate-950 hover:bg-emerald-400"
                  >
                    {copiedKey === "termux" ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        <span>کپی شد</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>کپی دستور Termux</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-800 bg-[#070B14] p-4 space-y-3">
                <div className="text-sm font-bold text-amber-300">
                  روش ۲) اجرا روی کامپیوتر ویندوز / مک در ایران (۰ تومان هزینه)
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <a
                    href="/api/bridge/script"
                    download="arbix-iran-bridge.mjs"
                    className="flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
                  >
                    <Download className="h-4 w-4" />
                    <span>دانلود فایل arbix-iran-bridge.mjs</span>
                  </a>

                  <div
                    className="flex flex-1 items-center justify-between rounded-xl border border-slate-700 bg-[#0C1322] px-3 py-2 font-num text-sky-300"
                    dir="ltr"
                  >
                    <span>node arbix-iran-bridge.mjs</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText("bridge", "node arbix-iran-bridge.mjs")
                      }
                      className="rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200"
                    >
                      {copiedKey === "bridge" ? "کپی شد ✓" : "کپی دستور"}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: IRAN UBUNTU VPS 1-COMMAND INSTALLER */}
          {tab === "vps" && (
            <div className="space-y-4 rounded-xl border border-slate-800 bg-[#070B14] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-extrabold text-sky-300">
                  نصب تک‌خطی روی سرور مجازی لینوکس ایران (Ubuntu 22.04 / 24.04)
                </div>
                <span className="rounded bg-sky-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-sky-300">
                  مجهز به میرور داکر ابرآروان
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-[#0C1322] p-3">
                <div
                  className="flex items-center gap-2 overflow-x-auto font-num text-xs text-sky-300"
                  dir="ltr"
                >
                  <Terminal className="h-4 w-4 shrink-0 text-slate-400" />
                  <span>{oneLineInstallCmd}</span>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("ssh", oneLineInstallCmd)}
                  className="flex shrink-0 items-center gap-1 rounded-lg bg-sky-500 px-3 py-1.5 text-[11px] font-extrabold text-slate-950 hover:bg-sky-400"
                >
                  {copiedKey === "ssh" ? "کپی شد ✓" : "کپی دستور SSH"}
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: FREE CLOUDFLARE WORKER TELEGRAM PROXY */}
          {tab === "gateway" && (
            <form
              onSubmit={handleSaveGatewayUrls}
              className="space-y-4 rounded-xl border border-slate-800 bg-[#070B14] p-4"
            >
              <div>
                <div className="text-sm font-extrabold text-indigo-300">
                  پروکسی ۱۰۰٪ رایگان تلگرام روی کلودفلر (مخصوص سرورهای داخل ایران)
                </div>
                <p className="mt-1 leading-6 text-slate-300">
                  در پنل رایگان <strong>Cloudflare Workers</strong> (تا ۱۰۰,۰۰۰ درخواست رایگان در روز) یک ورکر بسازید و کد زیر را قرار دهید تا بدون نیاز به روشن کردن VPN روی سرور ایران، ربات تلگرام همواره متصل بماند:
                </p>
              </div>

              <div className="relative rounded-xl border border-slate-700 bg-[#0C1322] p-3">
                <pre
                  className="overflow-x-auto font-num text-[11px] leading-5 text-sky-300"
                  dir="ltr"
                >
                  {CLOUDFLARE_WORKER_SNIPPET}
                </pre>
                <button
                  type="button"
                  onClick={() => copyText("cf", CLOUDFLARE_WORKER_SNIPPET)}
                  className="absolute top-2.5 right-2.5 rounded bg-slate-800 px-2.5 py-1 text-[10.5px] font-bold text-slate-200 hover:bg-slate-700"
                >
                  {copiedKey === "cf" ? "کپی شد ✓" : "کپی کد کلودفلر"}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] text-slate-400">
                    درگاه API تلگرام (`TELEGRAM_API_BASE_URL`)
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={telegramApiUrl}
                    onChange={(e) => setTelegramApiUrl(e.target.value)}
                    placeholder="https://api.telegram.org"
                    className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#0C1322] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">
                    درگاه والکس (`WALLEX_BASE_URL`)
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={wallexUrl}
                    onChange={(e) => setWallexUrl(e.target.value)}
                    className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#0C1322] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-400">
                    درگاه نوبیتکس (`NOBITEX_BASE_URL`)
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={nobitexUrl}
                    onChange={(e) => setNobitexUrl(e.target.value)}
                    className="font-num mt-1 w-full rounded-lg border border-slate-700 bg-[#0C1322] px-3 py-2 text-white"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  تنظیمات در دیتابیس ذخیره می‌شوند.
                </span>
                <button
                  type="submit"
                  disabled={savingUrls}
                  className="flex items-center gap-1.5 rounded-xl bg-indigo-500 px-4 py-2 font-extrabold text-white hover:bg-indigo-400 disabled:opacity-50"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>ذخیره درگاه‌ها</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
