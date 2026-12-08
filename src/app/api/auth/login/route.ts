import { NextRequest, NextResponse } from "next/server";
import {
  createOwnerSessionToken,
  OWNER_SESSION_COOKIE,
  OWNER_SESSION_TTL_SECONDS,
  ownerPasswordIsConfigured,
  verifyOwnerPassword,
} from "@/lib/session-auth";

export const dynamic = "force-dynamic";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const loginAttempts = new Map<string, { count: number; windowStartedAt: number; blockedUntil: number }>();

function clientKey(request: NextRequest): string {
  const direct = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").map((value) => value.trim());
  // Prefer the last forwarded address, usually added by the trusted edge proxy.
  return direct || forwarded?.at(-1) || "unknown-client";
}

function setNoStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store");
  return response;
}

export async function POST(request: NextRequest) {
  if (!ownerPasswordIsConfigured()) {
    return setNoStore(
      NextResponse.json(
        { ok: false, error: "Owner login is not configured. Set ARBIX_OWNER_PASSWORD and a 32+ character ARBIX_SESSION_SECRET." },
        { status: 503 }
      )
    );
  }

  const now = Date.now();
  const key = clientKey(request);
  let attempt = loginAttempts.get(key);
  if (!attempt || now - attempt.windowStartedAt >= WINDOW_MS) {
    attempt = { count: 0, windowStartedAt: now, blockedUntil: 0 };
  }

  if (attempt.blockedUntil > now) {
    return setNoStore(
      NextResponse.json({ ok: false, error: "Too many login attempts. Try again later." }, { status: 429 })
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return setNoStore(NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 }));
  }

  const password =
    body && typeof body === "object" && "password" in body && typeof body.password === "string"
      ? body.password
      : "";

  if (!verifyOwnerPassword(password)) {
    attempt.count += 1;
    if (attempt.count >= MAX_ATTEMPTS) attempt.blockedUntil = now + WINDOW_MS;
    loginAttempts.set(key, attempt);
    if (loginAttempts.size > 5000) {
      for (const [entryKey, value] of loginAttempts) {
        if (now - value.windowStartedAt >= WINDOW_MS || !value.blockedUntil) loginAttempts.delete(entryKey);
      }
    }
    return setNoStore(NextResponse.json({ ok: false, error: "رمز ورود نادرست است." }, { status: 401 }));
  }

  loginAttempts.delete(key);
  const token = createOwnerSessionToken(now);
  if (!token) {
    return setNoStore(NextResponse.json({ ok: false, error: "Login is not configured." }, { status: 503 }));
  }

  const nextValue =
    body && typeof body === "object" && "next" in body && typeof body.next === "string"
      ? body.next
      : "/";
  let redirectTo = "/";
  try {
    const destination = new URL(nextValue, request.nextUrl.origin);
    if (destination.origin === request.nextUrl.origin) {
      redirectTo = `${destination.pathname}${destination.search}${destination.hash}`;
    }
  } catch {
    // Keep the fallback same-origin destination for malformed input.
  }
  const response = setNoStore(NextResponse.json({ ok: true, redirectTo }));
  response.cookies.set(OWNER_SESSION_COOKIE, token, {
    httpOnly: true,
    secure: request.nextUrl.protocol === "https:" || process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: OWNER_SESSION_TTL_SECONDS,
  });
  return response;
}
