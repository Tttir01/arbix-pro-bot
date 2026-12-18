"use client";

import React, { useState } from "react";
import {
  Rocket,
  ExternalLink,
  Download,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Puzzle,
  Cloud,
} from "lucide-react";

export function CloudOneClickDeployer() {
  const [githubToken, setGithubToken] = useState("");
  const [repoName, setRepoName] = useState("arbix-pro-bot");
  const [isPrivate, setIsPrivate] = useState(true);
  const [koyebToken, setKoyebToken] = useState("");
  const [pushing, setPushing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deployLinks, setDeployLinks] = useState<{
    repoUrl: string;
    renderOneClickUrl: string;
    koyebOneClickUrl: string;
    koyebDirectMessage?: string;
  } | null>(null);

  async function handleAutoPushAndGenerateButtons(e: React.FormEvent) {
    e.preventDefault();
    setPushing(true);
    setErrorMsg(null);
    setDeployLinks(null);

    try {
      const res = await fetch("/api/deploy/cloud-push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          githubToken: githubToken.trim(),
          repoName: repoName.trim() || "arbix-pro-bot",
          isPrivate,
          koyebApiToken: koyebToken.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setErrorMsg(json.error || "خطا در آماده‌سازی استقرار خودکار");
        return;
      }

      setDeployLinks({
        repoUrl: json.repoUrl,
        renderOneClickUrl: json.renderOneClickUrl,
        koyebOneClickUrl: json.koyebOneClickUrl,
        koyebDirectMessage: json.koyebDirectResult?.triggered
          ? json.koyebDirectResult.message
          : undefined,
      });
    } catch {
      setErrorMsg("خطا در ارتباط با سرور");
    } finally {
      setGithubToken("");
      setKoyebToken("");
      setPushing(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* LEFT 7 COLS: 1-Click Auto-Installer for Render.com & Koyeb.com */}
      <div className="rounded-2xl border border-indigo-500/40 bg-gradient-to-b from-[#111936] to-[#0B1220] p-5 shadow-xl lg:col-span-7">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500 text-white shadow-lg shadow-indigo-500/30">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-white sm:text-base">
              نصب خودکار در رندر (`Render.com`) و کویب (`Koyeb.com`) — رایگان دائمی
            </h3>
            <p className="mt-1 text-xs leading-6 text-slate-300">
              چون Render و Koyeb به حساب شخصی شما وصل می‌شوند، فقط یک توکن GitHub وارد کنید تا همین سرور به‌طور خودکار کل کدهای پروژه را به اکانت شما منتقل کند و دکمه‌های{" "}
              <strong>نصب تک‌کلیکی Render و Koyeb</strong> را بسازد. برای جلوگیری از بازنویسی مخزن موجود، push فقط fast-forward است؛ اگر تاریخچهٔ مخزن ناسازگار باشد، انتقال رد می‌شود و چیزی پاک نخواهد شد:
            </p>
          </div>
        </div>

        <form
          onSubmit={handleAutoPushAndGenerateButtons}
          className="mt-4 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-200">
                  ۱. توکن گیت‌هاب شما (GitHub Token)
                </label>
                <a
                  href="https://github.com/settings/tokens/new?scopes=repo&description=ArbixProDeploy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-300 underline"
                >
                  <span>ساخت سریع توکن</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
              <input
                type="password"
                required
                dir="ltr"
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                className="font-num mt-1.5 w-full rounded-xl border border-slate-700 bg-[#070B14] px-3 py-2.5 text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-200">
                ۲. نام مخزن (دلخواه)
              </label>
              <input
                type="text"
                dir="ltr"
                value={repoName}
                onChange={(e) => setRepoName(e.target.value)}
                className="font-num mt-1.5 w-full rounded-xl border border-slate-700 bg-[#070B14] px-3 py-2.5 text-white focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-700 bg-[#070B14] p-3 text-[11px] text-slate-200">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(event) => setIsPrivate(event.target.checked)}
              className="mt-0.5 accent-indigo-500"
            />
            <span>
              مخزن خصوصی باشد (پیشنهادی). اگر مخزن موجود visibility متفاوتی داشته باشد، برای جلوگیری از افشای ناخواسته push رد می‌شود؛ آن را در GitHub تنظیم کنید یا آگاهانه گزینهٔ عمومی را انتخاب کنید. برای کارکرد مستقیم دکمه‌های استقرار عمومی ممکن است لازم باشد مخزن را public کنید.
            </span>
          </label>

          <div>
            <label className="block text-[11px] text-slate-400">
              توکن API کویب (اختیاری — اگر وارد کنید، سرویس Koyeb هم‌زمان بدون کلیک ساخته می‌شود):
            </label>
            <input
              type="password"
              dir="ltr"
              value={koyebToken}
              onChange={(e) => setKoyebToken(e.target.value)}
              placeholder="اختیاری: Koyeb Personal Access Token..."
              className="font-num mt-1 w-full rounded-xl border border-slate-800 bg-[#070B14] px-3 py-2 text-white placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none"
            />
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={pushing}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-500 py-3 text-xs font-extrabold text-white shadow-lg shadow-indigo-500/25 transition hover:bg-indigo-400 disabled:opacity-50"
          >
            <Rocket className="h-4 w-4" />
            <span>
              {pushing
                ? "در حال ساخت مخزن و انتقال خودکار کدها..."
                : "انتقال خودکار کدها و ساخت دکمه نصب Render و Koyeb"}
            </span>
          </button>
        </form>

        {/* Generated 1-Click Buttons for Render & Koyeb */}
        {deployLinks && (
          <div className="mt-4 space-y-3 rounded-xl border border-emerald-500/50 bg-emerald-500/10 p-4">
            <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                کدها با موفقیت به اکانت شما منتقل شد! اکنون روی هر کدام بزنید تا خودکار نصب شود:
              </span>
            </div>

            {deployLinks.koyebDirectMessage && (
              <div className="rounded-lg bg-sky-500/15 px-3 py-2 text-[11px] text-sky-200">
                {deployLinks.koyebDirectMessage}
              </div>
            )}

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <a
                href={deployLinks.renderOneClickUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-xs font-extrabold text-slate-950 shadow-md hover:bg-emerald-400"
              >
                <Sparkles className="h-4 w-4" />
                <span>نصب یک‌کلیکی در Render.com (+ دیتابیس رایگان)</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>

              <a
                href={deployLinks.koyebOneClickUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 rounded-xl bg-sky-500 py-3 text-xs font-extrabold text-slate-950 shadow-md hover:bg-sky-400"
              >
                <Rocket className="h-4 w-4" />
                <span>نصب یک‌کلیکی در Koyeb.com (رایگان)</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        )}
      </div>

      {/* RIGHT 5 COLS: Android "Kiwi Browser" Extension (.zip) — Zero Termux! */}
      <div className="flex flex-col justify-between rounded-2xl border border-emerald-500/40 bg-gradient-to-b from-[#0C221E] to-[#0B1220] p-5 shadow-xl lg:col-span-5">
        <div>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/25">
              <Puzzle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-white sm:text-base">
                افزونه اختصاصی مرورگر کیوی (`Kiwi Browser`) در اندروید!
              </h3>
              <p className="mt-1 text-xs leading-6 text-slate-300">
                بدون نیاز به Termux و بدون هیچ خط فرمانی! مرورگر اندرویدی{" "}
                <strong>Kiwi Browser</strong> از افزونه‌های زیپ پشتیبانی می‌کند و افزونه زیر مستقیماً با IP ایرانِ گوشی شما به والکس و نوبیتکس وصل می‌شود:
              </p>
            </div>
          </div>

          <ol className="mt-3.5 list-decimal space-y-1.5 pr-4 text-xs leading-6 text-slate-200">
            <li>
              فایل زیپ افزونه را با دکمه سبز زیر روی گوشی دانلود کنید.
            </li>
            <li>
              مرورگر <strong>Kiwi Browser</strong> را در گوشی باز کنید، سه نقطه بالا <strong>(⋮)</strong> و سپس گزینه{" "}
              <strong>Extensions (افزونه‌ها)</strong> را بزنید.
            </li>
            <li>
              کلید <strong>Developer mode</strong> بالای صفحه را روشن کنید، روی دکمه{" "}
              <strong>`+ (from .zip/.crx/.user.js)`</strong> بزنید و فایل دانلودشده را انتخاب کنید!
            </li>
          </ol>
        </div>

        <a
          href="/api/bridge/kiwi-extension"
          download="arbix-kiwi-browser-extension.zip"
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-3 text-xs font-extrabold text-slate-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 active:scale-[0.99]"
        >
          <Download className="h-4 w-4" />
          <span>دانلود افزونه آماده مرورگر کیوی (.zip)</span>
        </a>
      </div>
    </div>
  );
}
