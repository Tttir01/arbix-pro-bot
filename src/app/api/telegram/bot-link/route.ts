import { NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { ensureArbixSeeded } from "@/lib/seed";
import { resolveEffectiveCredentials } from "@/lib/vault";
import { resolveTelegramApiBase } from "@/lib/telegram";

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
      });
    }

    const apiBase = await resolveTelegramApiBase(cfg?.telegramApiBaseUrl);
    const res = await fetch(`${apiBase}/bot${creds.telegramBotToken}/getMe`, {
      signal: AbortSignal.timeout(3500),
      cache: "no-store",
    });
    const json = (await res.json()) as {
      ok?: boolean;
      result?: { username?: string; first_name?: string };
    };

    if (!res.ok || !json.ok || !json.result?.username) {
      return NextResponse.json({ ok: false, hasToken: true });
    }

    const username = json.result.username;
    return NextResponse.json({
      ok: true,
      username,
      botName: json.result.first_name || "Arbix Pro Bot",
      deepLink: `https://t.me/${username}?start=menu`,
      tgAppProtocolLink: `tg://resolve?domain=${username}&start=menu`,
    });
  } catch {
    return NextResponse.json({ ok: false });
  }
}
