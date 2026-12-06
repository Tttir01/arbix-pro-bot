import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    "localhost:3000";
  const baseUrl = `${proto}://${host}`;

  const batContent = [
    "@echo off",
    "chcp 65001 >nul",
    "title Arbix Pro - Iran Live Exchange Bridge",
    "echo ========================================================",
    "echo   Arbix Pro - اتصال خودکار به والکس و نوبیتکس از ویندوز",
    "echo ========================================================",
    "where node >nul 2>nul",
    "if %errorlevel% neq 0 (",
    "  echo [ERROR] لطفا ابتدا برنامه Node.js را از سایت nodejs.org نصب کنید.",
    "  pause",
    "  exit /b 1",
    ")",
    "echo در حال دریافت آخرین نسخه پل اجرایی...",
    `curl -fsSL "${baseUrl}/api/bridge/script" -o "%TEMP%\\arbix-iran-bridge.mjs"`,
    "echo در حال اتصال به داشبورد و صرافی با IP ایران شما...",
    `node "%TEMP%\\arbix-iran-bridge.mjs"`,
    "pause",
  ].join("\r\n");

  return new NextResponse(batContent, {
    status: 200,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": 'attachment; filename="Arbix-Start-Iran-Bridge.bat"',
      "Cache-Control": "no-store",
    },
  });
}
