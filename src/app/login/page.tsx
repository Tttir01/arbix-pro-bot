"use client";

import { FormEvent, useState } from "react";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError("");

    try {
      const params = new URLSearchParams(window.location.search);
      const next = params.get("next") || "/";
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        body: JSON.stringify({ password, next }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        setError(result.error || "ورود انجام نشد. دوباره تلاش کنید.");
        return;
      }
      window.location.assign(result.redirectTo || "/");
    } catch {
      setError("ارتباط با سرور برقرار نشد. اتصال را بررسی کنید.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-12" dir="rtl">
      <section className="w-full max-w-md rounded-3xl border border-slate-800 bg-[#0C1322] p-7 shadow-2xl sm:p-9">
        <div className="mb-8">
          <p className="mb-2 text-xs font-semibold tracking-[0.2em] text-emerald-400">ARBIX PRO</p>
          <h1 className="text-2xl font-bold text-white">ورود مالک سامانه</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            برای دسترسی به داشبورد و APIهای مدیریتی، رمز مالک را وارد کنید.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <label className="block text-sm font-medium text-slate-200" htmlFor="owner-password">
            رمز عبور
          </label>
          <input
            id="owner-password"
            type="password"
            autoComplete="current-password"
            required
            maxLength={1024}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-left text-white outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
            dir="ltr"
          />

          {error && (
            <p role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm leading-6 text-rose-200">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting || !password}
            className="w-full rounded-xl bg-emerald-500 px-4 py-3 font-bold text-slate-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? "در حال بررسی…" : "ورود امن"}
          </button>
        </form>

        <p className="mt-6 text-xs leading-5 text-slate-500">
          نشست ورود به‌صورت کوکی امن و فقط‌سمت‌سرور نگه‌داری می‌شود و پس از ۱۲ ساعت منقضی خواهد شد.
        </p>
      </section>
    </main>
  );
}
