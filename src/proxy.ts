import { NextRequest, NextResponse } from "next/server";
import { isValidOwnerSessionToken, OWNER_SESSION_COOKIE } from "@/lib/session-auth";

const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/health",
  "/api/pwa-icon",
  "/manifest.webmanifest",
  "/api/telegram/webhook",
  // Public deployment downloads contain only the public source bundle/example env, never .env.
  "/api/deploy/install",
  "/api/deploy/bundle",
  "/api/deploy/zip",
  // These endpoints validate their own bridge/GitHub credentials.
  "/api/bridge",
  "/api/bridge/sync",
  "/api/telegram/bridge",
]);

function isStaticAsset(pathname: string): boolean {
  return (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml"
  );
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (isStaticAsset(pathname) || PUBLIC_PATHS.has(pathname)) return NextResponse.next();

  const sessionToken = request.cookies.get(OWNER_SESSION_COOKIE)?.value;
  if (isValidOwnerSessionToken(sessionToken)) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { ok: false, error: "Authentication required", code: "OWNER_LOGIN_REQUIRED" },
      { status: 401, headers: { "Cache-Control": "no-store" } }
    );
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
