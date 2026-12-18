import { NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { ensureArbixSeeded } from "@/lib/seed";
import { resolveEffectiveCredentials } from "@/lib/vault";
import { resolveTelegramApiBase } from "@/lib/telegram";
import { readBoundedJson } from "@/lib/bounded-json";
import { normalizeTelegramBotProfile } from "@/lib/telegram-bot-profile";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureArbixSeeded();
    const [cfg] = await db.select().from(arbixConfig).limit(1);
    const creds = resolveEffectiveCredentials(cfg);

    if (!creds.telegramBotToken) {
      return NextResponse.json({
        ok: false,
        hasToken: false,
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const apiBase = await resolveTelegramApiBase(cfg?.telegramApiBaseUrl);
    const res = await fetch(`${apiBase}/bot${creds.telegramBotToken}/getMe`, {
      redirect: "error",
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });
    const parsed = await readBoundedJson(res, 64 * 1024);
    if (!parsed.ok || !parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
      return NextResponse.json({ ok: false, hasToken: true }, { headers: { "Cache-Control": "no-store" } });
    }
    const profile = res.ok ? normalizeTelegramBotProfile(parsed.value) : null;
    if (!profile) return NextResponse.json({ ok: false, hasToken: true }, { headers: { "Cache-Control": "no-store" } });

    const { username, botName } = profile;
    return NextResponse.json({
      ok: true,
      username,
      botName,
      deepLink: `https://t.me/${username}?start=menu`,
      tgAppProtocolLink: `tg://resolve?domain=${username}&start=menu`,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: false }, { headers: { "Cache-Control": "no-store" } });
  }
}
