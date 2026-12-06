import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    "localhost:3000";
  const baseUrl = `${proto}://${host}`;

  const termuxScript = `#!/data/data/com.termux/files/usr/bin/bash
export DEBIAN_FRONTEND=noninteractive
echo "====================================================="
echo "📱 راه‌اندازی خودکار و بدون سوال پل ایران در Termux"
echo "====================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "📦 در حال نصب Node.js..."
  apt-get update -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" || true
  apt-get install -y -o Dpkg::Options::="--force-confdef" -o Dpkg::Options::="--force-confold" nodejs-lts curl || apt-get install -y nodejs curl
fi

mkdir -p "$HOME/arbix-bridge"
cd "$HOME/arbix-bridge"
curl -fsSL "${baseUrl}/api/bridge/script" -o arbix-iran-bridge.mjs

if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
fi

echo "✅ پل ایران فعال شد! اکنون به مرورگر یا تلگرام برگردید."
node arbix-iran-bridge.mjs
`;

  return new NextResponse(termuxScript, {
    status: 200,
    headers: {
      "Content-Type": "text/x-shellscript; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
