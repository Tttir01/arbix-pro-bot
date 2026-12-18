import { NextResponse } from "next/server";
import { normalizeHttpsOrigin } from "@/lib/config-validation";

export const dynamic = "force-dynamic";

export async function GET() {
  const baseUrl =
    normalizeHttpsOrigin(process.env.RENDER_EXTERNAL_URL) ??
    normalizeHttpsOrigin(process.env.NEXT_PUBLIC_APP_URL);
  if (!baseUrl) {
    return NextResponse.json(
      { ok: false, error: "Installer unavailable: configure a public HTTPS app origin." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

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
