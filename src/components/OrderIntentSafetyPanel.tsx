"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, ShieldAlert, XCircle } from "lucide-react";

interface OrderIntentInventoryItem {
  id: number;
  clientRequestId: string | null;
  status: string;
  legsJson: string;
  exchangeOrderIdsJson: string | null;
  updatedAt: string;
  journalDataTruncated: boolean;
  automaticResubmissionAllowed: false;
}

interface JournalAudit {
  valid: boolean;
  eventCount: number;
  issue?: string;
}

interface OrderIntentSafetyPanelProps {
  onShowToast: (message: string) => void;
}

function countJsonArray(valueJson: string): number | null {
  try {
    const value: unknown = JSON.parse(valueJson);
    return Array.isArray(value) ? value.length : null;
  } catch {
    return null;
  }
}

export function OrderIntentSafetyPanel({ onShowToast }: OrderIntentSafetyPanelProps) {
  const [intents, setIntents] = useState<OrderIntentInventoryItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [auditingId, setAuditingId] = useState<number | null>(null);
  const [audits, setAudits] = useState<Record<number, JournalAudit>>({});
  const [error, setError] = useState<string | null>(null);

  const fetchPage = useCallback(async (cursor?: string, append = false) => {
    if (append) setLoadingMore(true);
    else {
      setLoading(true);
      setAudits({});
    }
    setError(null);
    try {
      const params = new URLSearchParams({ limit: "50" });
      if (cursor) params.set("cursor", cursor);
      const response = await fetch(`/api/orders/reconciliation?${params}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok || !body.ok) {
        throw new Error(body.error || "فهرست ژورنال در دسترس نیست.");
      }
      const page = Array.isArray(body.intents) ? body.intents as OrderIntentInventoryItem[] : [];
      setIntents((previous) => append ? [...previous, ...page] : page);
      setNextCursor(typeof body.nextCursor === "string" ? body.nextCursor : null);
    } catch (fetchError) {
      setError(fetchError instanceof Error ? fetchError.message : "خطای ناشناخته در دریافت ژورنال.");
      if (!append) setIntents([]);
      setNextCursor(null);
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchPage(), 0);
    return () => window.clearTimeout(timer);
  }, [fetchPage]);

  async function auditIntent(id: number) {
    setAuditingId(id);
    setAudits((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    try {
      const response = await fetch(`/api/orders/reconciliation/${id}`, { cache: "no-store" });
      const body = await response.json();
      if (!response.ok || !body.ok) throw new Error(body.error || "ممیزی ژورنال ناموفق بود.");
      setAudits((previous) => ({ ...previous, [id]: body.audit as JournalAudit }));
    } catch (auditError) {
      onShowToast(auditError instanceof Error ? auditError.message : "ممیزی ژورنال در دسترس نیست.");
    } finally {
      setAuditingId(null);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-amber-500/20 bg-slate-950/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-amber-500/10 p-2 text-amber-300">
            <ShieldAlert size={20} />
          </div>
          <div>
            <h2 className="font-bold text-slate-100">ژورنال سفارش‌های نیازمند بررسی</h2>
            <p className="mt-1 max-w-3xl text-xs leading-6 text-amber-100/70">
              فقط نمایش و ممیزی ساختاری؛ این بخش با صرافی تطبیق نمی‌دهد و امکان ارسال مجدد سفارش ندارد.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void fetchPage()}
          disabled={loading || loadingMore || auditingId !== null}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
          تازه‌سازی
        </button>
      </div>

      <div className="flex items-start gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs leading-5 text-slate-400">
        <AlertTriangle size={15} className="mt-0.5 shrink-0 text-amber-400" />
        <span>
          صفحه‌ها snapshot تراکنشی نیستند؛ اگر وضعیت سفارش‌ها هم‌زمان تغییر کند، فهرست را تازه‌سازی کنید. «ممیزی معتبر» فقط زنجیرهٔ رویدادهای محلی را تأیید می‌کند، نه وضعیت صرافی.
        </span>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading ? (
        <p className="py-6 text-center text-sm text-slate-400">در حال خواندن ژورنال…</p>
      ) : error ? null : intents.length === 0 ? (
        <p className="rounded-xl border border-slate-800 p-5 text-center text-sm text-slate-400">
          مورد unresolved برای نمایش پیدا نشد.
        </p>
      ) : (
        <div className="space-y-3">
          {intents.map((intent) => {
            const audit = audits[intent.id];
            const legCount = countJsonArray(intent.legsJson);
            const exchangeOrderIdCount = countJsonArray(intent.exchangeOrderIdsJson || "[]");
            return (
              <article key={intent.id} className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs text-slate-400">#{intent.id}</span>
                    <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-200">
                      {intent.status}
                    </span>
                    <span className="text-xs text-slate-500">
                      {new Date(intent.updatedAt).toLocaleString("fa-IR")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void auditIntent(intent.id)}
                    disabled={loading || loadingMore || auditingId !== null}
                    className="rounded-lg border border-cyan-500/30 px-3 py-1.5 text-xs text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-50"
                  >
                    {auditingId === intent.id ? "در حال ممیزی…" : "ممیزی ساختاری"}
                  </button>
                </div>
                <div className="mt-3 grid gap-2 text-xs text-slate-400 sm:grid-cols-2">
                  <p>شناسهٔ درخواست: <code className="break-all text-slate-300">{intent.clientRequestId || "ثبت نشده"}</code></p>
                  <p>تعداد legها: {legCount ?? "نامعتبر"} · شناسه‌های صرافی ثبت‌شده: {exchangeOrderIdCount ?? "نامعتبر"}</p>
                </div>
                {intent.journalDataTruncated && (
                  <p className="mt-2 flex items-center gap-1 text-xs text-amber-200">
                    <AlertTriangle size={14} />
                    دادهٔ قدیمی از سقف پاسخ عبور کرده؛ جزئیات محدود شده و برای بررسی مستقل علامت‌گذاری شده است.
                  </p>
                )}
                {audit && (
                  <div className={`mt-3 flex items-center gap-2 rounded-lg p-2 text-xs ${audit.valid ? "bg-emerald-500/10 text-emerald-200" : "bg-rose-500/10 text-rose-200"}`}>
                    {audit.valid ? <CheckCircle2 size={15} /> : <XCircle size={15} />}
                    {audit.valid
                      ? `زنجیرهٔ محلی معتبر است (${audit.eventCount} رویداد)؛ وضعیت صرافی بررسی نشده.`
                      : `ناهمخوانی ژورنال: ${audit.issue || "نامشخص"} (${audit.eventCount} رویداد)`}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {nextCursor && !loading && (
        <div className="text-center">
          <button
            type="button"
            onClick={() => void fetchPage(nextCursor, true)}
            disabled={loadingMore}
            className="rounded-lg border border-slate-700 px-4 py-2 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-50"
          >
            {loadingMore ? "در حال بارگذاری…" : "بارگذاری موارد بعدی"}
          </button>
        </div>
      )}
    </section>
  );
}
