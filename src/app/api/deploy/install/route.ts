import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const requestedProto =
    request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase() ||
    request.nextUrl.protocol.replace(":", "");
  const proto = requestedProto === "http" ? "http" : "https";
  const requestedHost =
    request.headers.get("x-forwarded-host")?.split(",")[0].trim() ||
    request.headers.get("host")?.trim() ||
    request.nextUrl.host;
  const host = /^[a-zA-Z0-9.-]+(?::[0-9]{1,5})?$/.test(requestedHost)
    ? requestedHost
    : request.nextUrl.host;
  const baseUrl = `${proto}://${host}`;

  const installerScript = `#!/usr/bin/env bash
set -euo pipefail

echo "=================================================================="
echo "🇮🇷 انتقال و نصب خودکار Arbix Pro روی سرور ایران شما"
echo "=================================================================="

INSTALL_DIR="/opt/arbix-pro"
mkdir -p "$INSTALL_DIR"
cd "$INSTALL_DIR"

echo "⬇️ در حال دریافت بسته کامل کدهای Arbix Pro..."
curl -fsSL "${baseUrl}/api/deploy/bundle" -o arbix-pro.tar.gz
tar -xzf arbix-pro.tar.gz
rm -f arbix-pro.tar.gz
chmod +x deploy-iran-server.sh

echo "⚙️ اجرای نصب‌کننده داکر و دیتابیس PostgreSQL با میرور ایران..."
bash ./deploy-iran-server.sh
`;

  return new NextResponse(installerScript, {
    status: 200,
    headers: {
      "Content-Type": "text/x-shellscript; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
