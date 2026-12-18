import { safeErrorCategory } from "@/lib/safe-error";
import { NextRequest, NextResponse } from "next/server";
import { createPublicKey, verify as verifySignature } from "crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { arbixConfig, exchangeBalances } from "@/db/schema";
import { ensureArbixSeeded } from "@/lib/seed";
import { resolveEffectiveCredentials } from "@/lib/vault";
import { createNobitexApiKeyHeaders } from "@/lib/nobitex-api-key";
import { parseNobitexWallets, parseWallexBalanceMap } from "@/lib/external-balance-validation";
import { cancelResponseBody, readBoundedJson } from "@/lib/bounded-json";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function authorizationFailure(request: NextRequest): Promise<string | null> {
  const authorization = (request.headers.get("authorization") ?? "").trim();
  const token = authorization.toLowerCase().startsWith("bearer ") ? authorization.slice(7).trim() : "";
  if (token.length > 16_384) return "token_too_large";
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return "malformed_token";

  try {
    const header: unknown = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    const claims: unknown = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    if (!header || typeof header !== "object" || Array.isArray(header) || !claims || typeof claims !== "object" || Array.isArray(claims)) return "invalid_token_payload";
    const tokenHeader = header as Record<string, unknown>;
    const tokenClaims = claims as Record<string, unknown>;
    if (tokenHeader.alg !== "RS256" || typeof tokenHeader.kid !== "string" || tokenHeader.kid.length < 1 || tokenHeader.kid.length > 256) return "invalid_token_header";

    const now = Math.floor(Date.now() / 1000);
    const failedClaims = [
      tokenClaims.iss !== "https://token.actions.githubusercontent.com" && "issuer",
      tokenClaims.aud !== "arbix-pro-wallet-sync" && "audience",
      tokenClaims.repository !== "Tttir01/arbix-pro-bot" && "repository",
      tokenClaims.ref !== "refs/heads/main" && "ref",
      (typeof tokenClaims.event_name !== "string" || !["schedule", "workflow_dispatch"].includes(tokenClaims.event_name)) && "event",
      (typeof tokenClaims.exp !== "number" || !Number.isFinite(tokenClaims.exp) || tokenClaims.exp <= now) && "expiration",
      (typeof tokenClaims.iat !== "number" || !Number.isFinite(tokenClaims.iat) || tokenClaims.iat > now + 60 || now - tokenClaims.iat > 600) && "issued_at",
    ].filter(Boolean);
    if (failedClaims.length) {
      console.warn("Wallet bridge OIDC claim checks failed:", failedClaims.join(","));
      return "token_claims_rejected";
    }

    const jwksResponse = await fetch("https://token.actions.githubusercontent.com/.well-known/jwks", {
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!jwksResponse.ok) return "jwks_unavailable";
    const parsedJwks = await readBoundedJson(jwksResponse, 128 * 1024);
    if (!parsedJwks.ok || !parsedJwks.value || typeof parsedJwks.value !== "object" || Array.isArray(parsedJwks.value)) return "jwks_invalid";
    const keys = (parsedJwks.value as { keys?: unknown }).keys;
    if (!Array.isArray(keys) || keys.length > 32) return "jwks_invalid";
    const jwk = keys.find((key: any) =>
      key && typeof key === "object" && key.kid === tokenHeader.kid && key.kty === "RSA" &&
      key.alg === "RS256" && key.use === "sig" && typeof key.n === "string" &&
      /^[A-Za-z0-9_-]{300,1400}$/.test(key.n) && key.e === "AQAB"
    );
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

type Balance = Awaited<ReturnType<typeof parseWallexBalanceMap>>[number];

async function readWallex(apiKey: string): Promise<Balance[]> {
  const response = await fetch("https://api.wallex.ir/v1/account/balances", {
    method: "GET",
    headers: { "X-API-Key": apiKey, Accept: "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    cancelResponseBody(response);
    throw new Error("Wallex HTTP " + response.status);
  }
  const parsedResponse = await readBoundedJson(response, 1024 * 1024);
  if (!parsedResponse.ok) throw new Error("Wallex returned invalid or oversized balance data");
  const data = parsedResponse.value as { result?: { balances?: unknown } };
  return parseWallexBalanceMap(data?.result?.balances);
}

type NobitexCredentials = {
  nobitexApiToken: string;
  nobitexApiKey: string;
  nobitexApiPrivateKey: string;
};

async function readNobitex(credentials: NobitexCredentials): Promise<Balance[]> {
  const path = "/users/wallets/list";
  const hasApiKeyConfig = Boolean(credentials.nobitexApiKey || credentials.nobitexApiPrivateKey);
  const headers: Record<string, string> = { Accept: "application/json" };

  if (hasApiKeyConfig) {
    if (!credentials.nobitexApiKey || !credentials.nobitexApiPrivateKey) {
      throw new Error("Nobitex API-key auth requires both NOBITEX_API_KEY and NOBITEX_API_PRIVATE_KEY");
    }
    Object.assign(headers, createNobitexApiKeyHeaders({
      publicKey: credentials.nobitexApiKey,
      privateKey: credentials.nobitexApiPrivateKey,
      method: "GET",
      pathAndQuery: path,
    }));
  } else if (credentials.nobitexApiToken) {
    // Keep compatibility with legacy Nobitex user tokens.
    const apiToken = credentials.nobitexApiToken.replace(/^Token\s+/i, "").trim();
    headers.Authorization = "Token " + apiToken;
  } else {
    throw new Error("Nobitex read-only credentials are not configured");
  }

  const response = await fetch("https://apiv2.nobitex.ir" + path, {
    method: "GET",
    headers,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    cancelResponseBody(response);
    throw new Error("Nobitex HTTP " + response.status);
  }
  const parsedResponse = await readBoundedJson(response, 1024 * 1024);
  if (!parsedResponse.ok) throw new Error("Nobitex returned invalid or oversized wallet data");
  const data = parsedResponse.value as { status?: unknown; wallets?: unknown };
  if (data?.status !== "ok") throw new Error("Nobitex returned an invalid wallet-list response");
  return parseNobitexWallets(data.wallets);
}

type ExchangeSnapshot = { exchange: Balance["exchange"]; balances: Balance[] };

async function saveBalances(snapshots: ExchangeSnapshot[]) {
  // Replace every successfully-read venue, including an empty but valid wallet
  // list. Failed/missing venues are omitted so their last snapshot is preserved.
  let updatedCount = 0;
  await db.transaction(async (tx) => {
    for (const snapshot of snapshots) {
      await tx.delete(exchangeBalances)
        .where(eq(exchangeBalances.exchange, snapshot.exchange));
      if (snapshot.balances.length) {
        await tx.insert(exchangeBalances).values(snapshot.balances.map((item) => ({
          exchange: item.exchange,
          asset: item.asset,
          freeAmount: item.free,
          lockedAmount: item.locked,
          updatedAt: new Date(),
        })));
      }
      updatedCount += snapshot.balances.length;
    }
  });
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
    const hasNobitexCredentials = Boolean(
      credentials.nobitexApiToken || credentials.nobitexApiKey || credentials.nobitexApiPrivateKey,
    );
    if (!credentials.wallexApiKey && !hasNobitexCredentials) {
      return NextResponse.json({ ok: false, error: "No exchange read-only API credentials are configured in the server environment or vault" }, { status: 424 });
    }

    const results = await Promise.allSettled([
      credentials.wallexApiKey ? readWallex(credentials.wallexApiKey) : Promise.resolve([] as Balance[]),
      hasNobitexCredentials
        ? readNobitex(credentials)
        : Promise.resolve([] as Balance[]),
    ]);

    const snapshots: ExchangeSnapshot[] = [];
    const errors: string[] = [];
    if (!credentials.wallexApiKey) {
      errors.push("Wallex: read-only credentials not configured");
    } else if (results[0].status === "fulfilled") {
      snapshots.push({ exchange: "wallex", balances: results[0].value });
    } else {
      errors.push("Wallex: " + (results[0].reason instanceof Error ? results[0].reason.message : "request failed"));
    }

    if (!hasNobitexCredentials) {
      errors.push("Nobitex: read-only credentials not configured");
    } else if (results[1].status === "fulfilled") {
      snapshots.push({ exchange: "nobitex", balances: results[1].value });
    } else {
      errors.push("Nobitex: " + (results[1].reason instanceof Error ? results[1].reason.message : "request failed"));
    }

    if (!snapshots.length) {
      return NextResponse.json({ ok: false, updatedCount: 0, errors }, { status: 502, headers: { "Cache-Control": "no-store" } });
    }

    const updatedCount = await saveBalances(snapshots);
    const wallexAssets = snapshots.find((x) => x.exchange === "wallex")?.balances.length ?? 0;
    const nobitexAssets = snapshots.find((x) => x.exchange === "nobitex")?.balances.length ?? 0;
    if (config) {
      await db.update(arbixConfig)
        .set({ lastBridgeHeartbeatAt: new Date() })
        .where(eq(arbixConfig.id, config.id));
    }

    return NextResponse.json({
      ok: errors.length === 0,
      mode: "READ_ONLY",
      updatedCount,
      wallexAssets,
      nobitexAssets,
      errors,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("POST /api/bridge/sync error:", safeErrorCategory(error));
    return NextResponse.json({ ok: false, error: "Wallet sync failed" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
