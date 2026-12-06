"use client";

import React, { useState, useEffect } from "react";
import {
  Smartphone,
  Monitor,
  BookOpen,
  Download,
  Copy,
  Check,
  FolderGit2,
} from "lucide-react";

interface DocsPayload {
  androidMd: string;
  computerMd: string;
  readmeMd: string;
}

export function UserGuidePanel() {
  const [activeDoc, setActiveDoc] = useState<"android" | "computer" | "readme">(
    "android"
  );
  const [docs, setDocs] = useState<DocsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    let mounted = true;
    fetch("/api/docs", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (mounted && j.ok) {
          setDocs({
            androidMd: j.androidMd,
            computerMd: j.computerMd,
            readmeMd: j.readmeMd,
          });
        }
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const currentText =
    activeDoc === "android"
      ? docs?.androidMd ?? ""
      : activeDoc === "computer"
      ? docs?.computerMd ?? ""
      : docs?.readmeMd ?? "";

  const currentFilePath =
    activeDoc === "android"
      ? "docs/GUIDE_ANDROID_FA.md"
      : activeDoc === "computer"
      ? "docs/GUIDE_COMPUTER_FA.md"
      : "README.md";

  async function handleCopyFullDoc() {
    if (!currentText) return;
    await navigator.clipboard.writeText(currentText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2200);
  }

  return (
    <section className="space-y-5">
      {/* Header & Switcher */}
      <div className="rounded-2xl border border-slate-800/90 bg-[#0C1322] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-emerald-500/15 p-2.5 text-emerald-400">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">
                مستندات و راهنمای گام‌به‌گام استفاده در اندروید و کامپیوتر
              </h2>
              <p className="text-xs text-slate-400">
                فایل‌های راهنما در مسیر{" "}
                <code className="font-num text-sky-300">docs/</code> و{" "}
                <code className="font-num text-sky-300">README.md</code> داخل پروژه و بسته نصبی ذخیره شده‌اند
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/docs?download=android"
              download="GUIDE_ANDROID_FA.md"
              className="flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <Download className="h-3.5 w-3.5" />
              <span>دانلود راهنمای اندروید</span>
            </a>

            <a
              href="/api/docs?download=computer"
              download="GUIDE_COMPUTER_FA.md"
              className="flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs font-bold text-sky-300 transition hover:bg-sky-500/20"
            >
              <Download className="h-3.5 w-3.5" />
              <span>دانلود راهنمای کامپیوتر</span>
            </a>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveDoc("android")}
              className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-extrabold transition ${
                activeDoc === "android"
                  ? "border-emerald-500 bg-emerald-500 text-slate-950 shadow-md"
                  : "border-slate-800 bg-[#070B14] text-slate-300 hover:text-white"
              }`}
            >
              <Smartphone className="h-4 w-4" />
              <span>راهنمای کامل گوشی اندروید (PWA + Termux)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDoc("computer")}
              className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-extrabold transition ${
                activeDoc === "computer"
                  ? "border-sky-500 bg-sky-500 text-slate-950 shadow-md"
                  : "border-slate-800 bg-[#070B14] text-slate-300 hover:text-white"
              }`}
            >
              <Monitor className="h-4 w-4" />
              <span>راهنمای کامل کامپیوتر (ویندوز / مک / لینوکس)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDoc("readme")}
              className={`flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-extrabold transition ${
                activeDoc === "readme"
                  ? "border-indigo-500 bg-indigo-500 text-white shadow-md"
                  : "border-slate-800 bg-[#070B14] text-slate-300 hover:text-white"
              }`}
            >
              <FolderGit2 className="h-4 w-4" />
              <span>مرور کلی پروژه (README.md)</span>
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="font-num rounded-lg border border-slate-800 bg-[#070B14] px-2.5 py-1 text-slate-400" dir="ltr">
              {currentFilePath}
            </span>
            <button
              type="button"
              onClick={handleCopyFullDoc}
              className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 font-bold text-slate-200 hover:bg-slate-700"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="text-emerald-300">کپی شد</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>کپی کل متن راهنما</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Rendered Document Reader */}
        <div className="mt-5 rounded-2xl border border-slate-800 bg-[#070B14] p-5 sm:p-6">
          {loading ? (
            <div className="py-12 text-center text-xs text-slate-400">
              در حال بارگذاری مستندات از داخل فایل‌های پروژه...
            </div>
          ) : (
            <div className="space-y-3 text-xs leading-7 text-slate-200 sm:text-[13px]">
              {currentText.split("\n").map((line, idx) => {
                const trimmed = line.trim();
                if (!trimmed) {
                  return <div key={idx} className="h-1.5" />;
                }
                if (trimmed === "---") {
                  return (
                    <hr
                      key={idx}
                      className="my-4 border-slate-800"
                    />
                  );
                }
                if (trimmed.startsWith("# ")) {
                  return (
                    <h1
                      key={idx}
                      className="text-base font-extrabold text-emerald-400 sm:text-lg"
                    >
                      {trimmed.slice(2)}
                    </h1>
                  );
                }
                if (trimmed.startsWith("## ")) {
                  return (
                    <h2
                      key={idx}
                      className="mt-4 border-r-4 border-sky-500 pr-3 text-sm font-extrabold text-white sm:text-[15px]"
                    >
                      {trimmed.slice(3)}
                    </h2>
                  );
                }
                if (trimmed.startsWith("### ")) {
                  return (
                    <h3
                      key={idx}
                      className="mt-2 font-bold text-amber-300"
                    >
                      {trimmed.slice(4)}
                    </h3>
                  );
                }
                if (trimmed.startsWith("```")) {
                  return null;
                }
                if (
                  line.startsWith("   ") &&
                  (trimmed.startsWith("curl ") ||
                    trimmed.startsWith("cd ") ||
                    trimmed.startsWith("node ") ||
                    trimmed.startsWith("npm ") ||
                    trimmed.startsWith("npx ") ||
                    trimmed.startsWith("cp ") ||
                    trimmed.startsWith("docker ") ||
                    trimmed.startsWith("DATABASE_URL=") ||
                    trimmed.startsWith("ARBIX_VAULT_SECRET=") ||
                    trimmed.startsWith("TELEGRAM_API_BASE_URL="))
                ) {
                  return (
                    <div
                      key={idx}
                      dir="ltr"
                      className="font-num my-1.5 overflow-x-auto rounded-xl border border-slate-800 bg-[#0D1526] px-3.5 py-2 text-xs text-emerald-300"
                    >
                      {trimmed}
                    </div>
                  );
                }
                if (
                  trimmed.startsWith("curl ") ||
                  trimmed.startsWith("cd ") ||
                  trimmed.startsWith("node ") ||
                  trimmed.startsWith("npm ") ||
                  trimmed.startsWith("npx ") ||
                  trimmed.startsWith("cp ") ||
                  trimmed.startsWith("docker ")
                ) {
                  return (
                    <div
                      key={idx}
                      dir="ltr"
                      className="font-num my-1 overflow-x-auto rounded-xl border border-slate-800 bg-[#0D1526] px-3.5 py-2 text-xs text-emerald-300"
                    >
                      {trimmed}
                    </div>
                  );
                }
                if (trimmed.startsWith("> ")) {
                  return (
                    <div
                      key={idx}
                      className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-amber-100"
                    >
                      {trimmed.slice(2)}
                    </div>
                  );
                }
                return (
                  <p key={idx} className="leading-7 text-slate-200">
                    {line}
                  </p>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
