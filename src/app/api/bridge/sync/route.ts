import { NextRequest, NextResponse } from "next/server";
import { createPublicKey, verify as verifySignature } from "crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { arbixConfig, exchangeBalances } from "@/db/schema";
import { ensureArbixSeeded } from "@/lib/seed";
import { resolveEffectiveCredentials } from "@/lib/vault";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function authorizationFailure(request: NextRequest): Promise<string | null> {
  const authorization = (request.headers.get("authorization") ?? "").trim();
  const token = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  const parts = token.split(".");
  if (parts.length !== 3) return "malformed_token";

  try {
    const header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (header.alg !== "RS256" || typeof header.kid !== "string") return "invalid_token_header";

    const now = Math.floor(Date.now() / 1000);
    const failedClaims = [
      claims.iss !== "https://token.actions.githubusercontent.com" && "issuer",
      claims.aud !== "arbix-pro-wallet-sync" && "audience",
      claims.repository !== "Tttir01/arbix-pro-bot" && "repository",
      claims.ref !== "refs/heads/main" && "ref",
      claims.sub !== "repo:Tttir01/arbix-pro-bot:ref:refs/heads/main" && "subject",
      !["schedule", "workflow_dispatch"].includes(claims.event_name) && "event",
      (!Number.isFinite(claims.exp) || claims.exp <= now) && "expiration",
      (!Number.isFinite(claims.iat) || claims.iat > now + 60 || now - claims.iat > 600) && "issued_at",
    ].filter(Boolean);
    if (failedClaims.length) {
      console.warn("Wallet bridge OIDC claim checks failed:", failedClaims.join(","));
      return "token_claims_rejected";
    }

    const jwksResponse = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks", {
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!jwksResponse.ok) return "jwks_unavailable";
    const jwks = await jwksResponse.json();
    const jwk = (jwks.keys ?? []).find((key: any) => key.kid === header.kid && key.kty === "RSA");
    if (!jwk) return "signing_key_not_found";

    const publicKey = createPublicKey({ key: jwk, format: "jwk" });
    const valid = verifySignature(
      "RSA-SHA256",
      Buffer.from(parts[0] + "." + parts[1], "utf8"),
      publicKey,
      Buffer.from(parts[2], "base64url"),
    );
    return valid ? null : "signature_invalid";
  } catch {
    return "token_validation_error";
  }
}

type Balance = { exchange: "wallex" | "nobitex"; asset: string; free: number; locked: number };

function validBalance(item: Balance): boolean {
  return /^[A-Z0-9]{2,15}$/.test(item.asset) &&
    Number.isFinite(item.free) && item.free >= 0 &&
    Number.isFinite(item.locked) && item.locked >= 0;
}

async function readWallex(apiKey: string): Promise<Balance[]> {
  const response = await fetch("https://api.wallex.ir/v1/account/balances", {
    method: "GET",
    headers: { "X-API-Key": apiKey, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Wallex HTTP " + response.status);
  const data = await response.json();
  const map = data?.result?.balances ?? {};
  return Object.entries(map).map(([symbol, raw]: [string, any]) => ({
    exchange: "wallex" as const,
    asset: symbol.toUpperCase() === "TMN" ? "IRT" : symbol.toUpperCase(),
    free: Number(raw?.value ?? 0),
    locked: Number(raw?.locked ?? 0),
  })).filter(validBalance);
}

async function readNobitex(apiToken: string): Promise<Balance[]> {
  const response = await fetch("https://apiv2.nobitex.ir/users/wallets/list", {
    method: "GET",
    headers: { Authorization: "Token " + apiToken, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Nobitex HTTP " + response.status);
  const data = await response.json();
  return (Array.isArray(data?.wallets) ? data.wallets : []).map((wallet: any) => {
    const currency = String(wallet?.currency ?? "").toUpperCase();
    const divisor = currency === "RLS" ? 10 : 1;
    return {
      exchange: "nobitex" as const,
      asset: currency === "RLS" ? "IRT" : currency,
      free: Number(wallet?.activeBalance ?? 0) / divisor,
      locked: Number(wallet?.blockedBalance ?? 0) / divisor,
    };
  }).filter(validBalance);
}

async function saveBalances(balances: Balance[]) {
  let updatedCount = 0;
  for (const item of balances) {
    const existing = await db.select({ id: exchangeBalances.id })
      .from(exchangeBalances)
      .where(and(
        eq(exchangeBalances.exchange, item.exchange),
        eq(exchangeBalances.asset, item.asset),
      ))
      .limit(1);

    if (existing.length) {
      await db.update(exchangeBalances)
        .set({ freeAmount: item.free, lockedAmount: item.locked, updatedAt: new Date() })
        .where(eq(exchangeBalances.id, existing[0].id));
    } else {
      await db.insert(exchangeBalances).values({
        exchange: item.exchange,
        asset: item.asset,
        freeAmount: item.free,
        lockedAmount: item.locked,
        updatedAt: new Date(),
      });
    }
    updatedCount++;
  }
  return updatedCount;
}

export async function POST(request: NextRequest) {
  const authFailure = await authorizationFailure(request);
  if (authFailure) {
    console.warn("Wallet bridge authorization rejected:", authFailure);
    return NextResponse.json({ ok: false, error: "Unauthorized", code: authFailure }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  try {
    await ensureArbixSeeded();
    const [config] = await db.select().from(arbixConfig).limit(1);
    const credentials = resolveEffectiveCredentials(config);
    if (!credentials.wallexApiKey && !credentials.nobitexApiToken) {
      return NextResponse.json({ ok: false, error: "No exchange read-only API credentials are configured in the Arbix vault" }, { status: 424 });
    }

    const results = await Promise.allSettled([
      credentials.wallexApiKey ? readWallex(credentials.wallexApiKey) : Promise.resolve([] as Balance[]),
      credentials.nobitexApiToken ? readNobitex(credentials.nobitexApiToken) : Promise.resolve([] as Balance[]),
    ]);

    const balances: Balance[] = [];
    const errors: string[] = [];
    if (results[0].status === "fulfilled") balances.push(...results[0].value);
    else errors.push("Wallex: " + (results[0].reason instanceof Error ? results[0].reason.message : "request failed"));
    if (results[1].status === "fulfilled") balances.push(...results[1].value);
    else errors.push("Nobitex: " + (results[1].reason instanceof Error ? results[1].reason.message : "request failed"));

    if (!balances.length) {
      return NextResponse.json({ ok: false, updatedCount: 0, errors }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }

    const updatedCount = await saveBalances(balances);
    if (config) {
      await db.update(arbixConfig)
        .set({ lastBridgeHeartbeatAt: new Date() })
        .where(eq(arbixConfig.id, config.id));
    }

    return NextResponse.json({
      ok: true,
      mode: "READ_ONLY",
      updatedCount,
      wallexAssets: balances.filter((x) => x.exchange === "wallex").length,
      nobitexAssets: balances.filter((x) => x.exchange === "nobitex").length,
      errors,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("POST /api/bridge/sync error:", error);
    return NextResponse.json({ ok: false, error: "Wallet sync failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
