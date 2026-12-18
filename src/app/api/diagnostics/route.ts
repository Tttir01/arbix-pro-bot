import { safeErrorCategory } from "@/lib/safe-error";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { sql } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { resolveEffectiveCredentials } from "@/lib/vault";
import { resolveTelegramApiBase } from "@/lib/telegram";
import { normalizeHttpsBaseUrl } from "@/lib/config-validation";
import { readBoundedJson } from "@/lib/bounded-json";

export const dynamic = "force-dynamic";

export interface SubsystemHealth {
  key: string;
  titleFa: string;
  status: "OK" | "WARN" | "ERROR";
  latencyMs: number;
  detailFa: string;
}

async function discardResponseBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // Diagnostics only needs status and latency for public connectivity checks.
  }
}

export async function GET() {
  try {
    await ensureArbixSeeded();
    const checks: SubsystemHealth[] = [];

    // 1. PostgreSQL Database Check
    const tDb = Date.now();
    await db.execute(sql`SELECT 1`);
    checks.push({
      key: "postgres",
      titleFa: "پایگاه داده PostgreSQL",
      status: "OK",
      latencyMs: Math.max(1, Date.now() - tDb),
      detailFa: "پایگاه داده پاسخ‌گو است؛ این بررسی تأییدکنندهٔ آمادگی سفارش LIVE نیست (LIVE قفل است).",
    });

    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const creds = resolveEffectiveCredentials(cfg);

    // 2. Telegram Bot API Check
    const tTg = Date.now();
    if (!creds.telegramBotToken || !creds.telegramChatId) {
      checks.push({
        key: "telegram",
        titleFa: "ربات تلگرام و گاوصندوق Chat ID",
        status: "WARN",
        latencyMs: 0,
        detailFa: "توکن یا شناسه چت تلگرام هنوز تنظیم نشده است.",
      });
    } else {
      try {
        const tgBase = await resolveTelegramApiBase(cfg?.telegramApiBaseUrl);
        const r = await fetch(`${tgBase}/bot${creds.telegramBotToken}/getMe`, {
          redirect: "error",
          signal: AbortSignal.timeout(3000),
          cache: "no-store",
        });
        const parsed = await readBoundedJson(r, 64 * 1024);
        const j = parsed.ok && parsed.value && typeof parsed.value === "object" && !Array.isArray(parsed.value)
          ? parsed.value as { ok?: unknown; result?: { username?: unknown } }
          : null;
        const username = typeof j?.result?.username === "string" && /^[A-Za-z0-9_]{1,64}$/.test(j.result.username)
          ? j.result.username
          : "Bot";
        if (r.ok && j?.ok === true) {
          checks.push({
            key: "telegram",
            titleFa: "ربات تلگرام و گاوصندوق Chat ID",
            status: "OK",
            latencyMs: Math.max(12, Date.now() - tTg),
            detailFa: `متصل به @${username} • شناسه چت در گاوصندوق قفل و محافظت‌شده است.`,
          });
        } else {
          checks.push({
            key: "telegram",
            titleFa: "ربات تلگرام و گاوصندوق Chat ID",
            status: "ERROR",
            latencyMs: Date.now() - tTg,
            detailFa: "پاسخ نامعتبر از توکن ربات تلگرام.",
          });
        }
      } catch {
        checks.push({
          key: "telegram",
          titleFa: "ربات تلگرام و گاوصندوق Chat ID",
          status: "WARN",
          latencyMs: Date.now() - tTg,
          detailFa:
            "ارتباط با api.telegram.org نیاز به Cloudflare Worker Proxy دارد (اگر روی سرور ایران هستید).",
        });
      }
    }

    // 3. Wallex Connectivity Check
    const tWlx = Date.now();
    const bridgeActive = Boolean(
      cfg?.lastBridgeHeartbeatAt &&
        Date.now() - new Date(cfg.lastBridgeHeartbeatAt).getTime() <= 16_000
    );

    try {
      const wBase =
        normalizeHttpsBaseUrl(cfg?.wallexBaseUrl) || "https://api.wallex.ir";
      const r = await fetch(`${wBase}/v1/markets`, {
        redirect: "error",
        signal: AbortSignal.timeout(1800),
        cache: "no-store",
      });
      const reachable = r.ok;
      await discardResponseBody(r);
      if (reachable) {
        checks.push({
          key: "wallex",
          titleFa: "فید عمومی بازار والکس (فقط خواندنی)",
          status: "OK",
          latencyMs: Math.max(8, Date.now() - tWlx),
          detailFa: "فقط endpoint عمومی بازار پاسخ داد؛ هیچ موجودی احراز‌شده یا سفارش بررسی نشد. LIVE قفل است.",
        });
      } else {
        throw new Error(`HTTP ${r.status}`);
      }
    } catch {
      checks.push({
        key: "wallex",
        titleFa: "فید عمومی بازار والکس (فقط خواندنی)",
        status: "WARN",
        latencyMs: Date.now() - tWlx,
        detailFa: bridgeActive
          ? "فید عمومی بازار پاسخ نداد؛ heartbeat پل فقط همگام‌سازی موجودی read-only را نشان می‌دهد، نه آمادگی اجرا. LIVE قفل است."
          : "فید عمومی بازار در دسترس نیست. پل یا کلید API راهکار فعال‌سازی LIVE نیست؛ LIVE قفل است.",
      });
    }

    // 4. Nobitex Connectivity Check
    const tNbx = Date.now();
    try {
      const nBase =
        normalizeHttpsBaseUrl(cfg?.nobitexBaseUrl) || "https://apiv2.nobitex.ir";
      const r = await fetch(
        `${nBase}/market/stats?srcCurrency=usdt&dstCurrency=rls`,
        {
          redirect: "error",
          signal: AbortSignal.timeout(1800),
          cache: "no-store",
        }
      );
      const reachable = r.ok;
      await discardResponseBody(r);
      if (reachable) {
        checks.push({
          key: "nobitex",
          titleFa: "فید عمومی بازار نوبیتکس (فقط خواندنی)",
          status: "OK",
          latencyMs: Math.max(8, Date.now() - tNbx),
          detailFa: "فقط endpoint عمومی بازار پاسخ داد؛ هیچ موجودی احراز‌شده یا سفارش بررسی نشد. LIVE قفل است.",
        });
      } else {
        throw new Error(`HTTP ${r.status}`);
      }
    } catch {
      checks.push({
        key: "nobitex",
        titleFa: "فید عمومی بازار نوبیتکس (فقط خواندنی)",
        status: "WARN",
        latencyMs: Date.now() - tNbx,
        detailFa: bridgeActive
          ? "فید عمومی بازار پاسخ نداد؛ heartbeat پل فقط همگام‌سازی موجودی read-only را نشان می‌دهد، نه آمادگی اجرا. LIVE قفل است."
          : "فید عمومی بازار در دسترس نیست. پل یا کلید API راهکار فعال‌سازی LIVE نیست؛ LIVE قفل است.",
      });
    }

    // 5. Global Spot Reference (KuCoin)
    const tGlb = Date.now();
    try {
      const r = await fetch(
        "https://api.kucoin.com/api/v1/market/orderbook/level1?symbol=LTC-USDT",
        { redirect: "error", signal: AbortSignal.timeout(2000), cache: "no-store" }
      );
      const reachable = r.ok;
      await discardResponseBody(r);
      checks.push({
        key: "global",
        titleFa: "فید مرجع بازار جهانی (USDT Spot)",
        status: reachable ? "OK" : "WARN",
        latencyMs: Math.max(15, Date.now() - tGlb),
        detailFa: reachable
          ? "دریافت زنده نرخ اسپات جهانی برقرار است."
          : "اختلال موقت در فید مرجع جهانی.",
      });
    } catch {
      checks.push({
        key: "global",
        titleFa: "فید مرجع بازار جهانی (USDT Spot)",
        status: "WARN",
        latencyMs: Date.now() - tGlb,
        detailFa: "عدم پاسخگویی موقت فید جهانی.",
      });
    }

    return NextResponse.json({
      ok: true,
      checkedAt: new Date().toISOString(),
      checks,
    });
  } catch (error) {
    console.error("GET /api/diagnostics error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در اجرای عیب‌یاب سیستم" },
      { status: 500 }
    );
  }
}
