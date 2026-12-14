import { NextRequest, NextResponse } from "next/server";
import { isIP } from "node:net";
import {
  createOwnerSessionToken,
  OWNER_SESSION_COOKIE,
  OWNER_SESSION_TTL_SECONDS,
  ownerPasswordIsConfigured,
  verifyOwnerPassword,
} from "@/lib/session-auth";
import { readBoundedJson } from "@/lib/bounded-json";
import { LoginAttemptLimiter } from "@/lib/login-rate-limit";

export const dynamic = "force-dynamic";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;
const loginAttempts = new LoginAttemptLimiter(WINDOW_MS, MAX_ATTEMPTS, 5_000);

function clientKey(request: NextRequest): string {
  const direct = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",").map((value) => value.trim());
  // Accept only IP-shaped proxy values so arbitrary header strings cannot grow the limiter key space.
  const candidate = direct || forwarded?.at(-1) || "";
  return candidate && isIP(candidate) ? candidate : "unknown-client";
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

  if (loginAttempts.isBlocked(key, now)) {
    return setNoStore(
      NextResponse.json({ ok: false, error: "Too many login attempts. Try again later." }, { status: 429 })
    );
  }

  const parsedBody = await readBoundedJson(request, 8 * 1024);
  if (!parsedBody.ok) {
    const tooLarge = parsedBody.reason === "too_large";
    return setNoStore(
      NextResponse.json(
        { ok: false, error: tooLarge ? "Request is too large." : "Invalid request." },
        { status: tooLarge ? 413 : 400 },
      ),
    );
  }
  const body = parsedBody.value;

  const password =
    body && typeof body === "object" && "password" in body && typeof body.password === "string"
      ? body.password
      : "";

  if (!verifyOwnerPassword(password)) {
    loginAttempts.recordFailure(key, now);
    return setNoStore(NextResponse.json({ ok: false, error: "رمز ورود نادرست است." }, { status: 401 }));
  }

  loginAttempts.clear(key);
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
