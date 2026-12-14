import { safeErrorCategory } from "@/lib/safe-error";
import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";

const execFileAsync = promisify(execFile);
export const dynamic = "force-dynamic";

const DASHBOARD_URL = "https://arbix-pro-bot.onrender.com";

export async function GET() {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "arbix-readonly-"));
  const zipPath = workDir + ".zip";

  const manifest = {
    manifest_version: 3,
    name: "Arbix Pro — Read-only Wallet Bridge",
    version: "2.0.0",
    description: "Read-only wallet balance sync for Wallex and Nobitex. No order or withdrawal permissions.",
    permissions: ["storage", "alarms"],
    host_permissions: [
      "https://api.wallex.ir/*",
      "https://apiv2.nobitex.ir/*",
      DASHBOARD_URL + "/*"
    ],
    background: { service_worker: "background.js" },
    action: { default_popup: "popup.html", default_title: "Arbix Wallet Sync" }
  };

  const backgroundJs = `
const DASHBOARD = ${JSON.stringify(DASHBOARD_URL)};
const WALLEX_URL = "https://api.wallex.ir/v1/account/balances";
const NOBITEX_URL = "https://apiv2.nobitex.ir/users/wallets/list";

async function settings() {
  return await chrome.storage.local.get(["bridgeToken", "wallexKey", "nobitexToken"]);
}

async function readJsonBounded(response, maxBytes = 1024 * 1024) {
  const length = response.headers.get("content-length");
  if (length && /^\\d+$/.test(length) && Number(length) > maxBytes) throw new Error("Response too large");
  if (!response.body) throw new Error("Empty response");
  const reader = response.body.getReader();
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    void reader.cancel().catch(() => {});
  }, 15000);
  let bytes = new Uint8Array(Math.min(maxBytes, 1024));
  let total = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (part.value.byteLength > maxBytes - total) {
        try { await reader.cancel(); } catch {}
        throw new Error("Response too large");
      }
      const required = total + part.value.byteLength;
      if (required > bytes.byteLength) {
        let capacity = bytes.byteLength;
        while (capacity < required) capacity = Math.min(maxBytes, capacity * 2);
        const grown = new Uint8Array(capacity);
        grown.set(bytes.subarray(0, total));
        bytes = grown;
      }
      bytes.set(part.value, total);
      total = required;
    }
    if (timedOut) throw new Error("Response timed out");
  } finally {
    clearTimeout(timeout);
    reader.releaseLock();
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, total)));
}

function safeAmount(value, divisor = 1) {
  if (typeof value !== "number" && (typeof value !== "string" || !/^(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?$/.test(value))) return null;
  const amount = Number(value) / divisor;
  return Number.isFinite(amount) && amount >= 0 && amount <= Number.MAX_SAFE_INTEGER ? amount : null;
}

async function readWallex(key) {
  if (!key) return [];
  const res = await fetch(WALLEX_URL, {
    method: "GET",
    headers: { "X-API-Key": key, "Accept": "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) throw new Error("Wallex HTTP " + res.status);
  const data = await readJsonBounded(res);
  const map = data?.result?.balances;
  if (!map || typeof map !== "object" || Array.isArray(map) || Object.keys(map).length > 500) throw new Error("Invalid Wallex balance map");
  const seen = new Set();
  return Object.entries(map).map(([rawAsset, value]) => {
    const asset = rawAsset.toUpperCase() === "TMN" ? "IRT" : rawAsset.toUpperCase();
    if (!value || typeof value !== "object" || value.value === undefined) throw new Error("Invalid Wallex balance entry");
    const free = safeAmount(value.value);
    const locked = value.locked === undefined ? 0 : safeAmount(value.locked);
    if (!/^[A-Z0-9]{2,15}$/.test(asset) || free === null || locked === null || seen.has(asset)) throw new Error("Invalid or duplicate Wallex balance entry");
    seen.add(asset);
    return { exchange: "wallex", asset, free, locked };
  });
}

async function readNobitex(token) {
  if (!token) return [];
  const res = await fetch(NOBITEX_URL, {
    method: "GET",
    headers: { "Authorization": "Token " + token, "Accept": "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(10_000)
  });
  if (!res.ok) throw new Error("Nobitex HTTP " + res.status);
  const data = await readJsonBounded(res);
  if (data?.status !== "ok" || !Array.isArray(data.wallets) || data.wallets.length > 500) throw new Error("Invalid Nobitex wallet list");
  const seen = new Set();
  return data.wallets.map(w => {
    if (!w || typeof w !== "object" || typeof w.currency !== "string" || w.activeBalance === undefined) throw new Error("Invalid Nobitex wallet entry");
    const cur = w.currency.toUpperCase();
    const asset = cur === "RLS" ? "IRT" : cur;
    const divisor = cur === "RLS" ? 10 : 1;
    const free = safeAmount(w.activeBalance, divisor);
    const locked = w.blockedBalance === undefined ? 0 : safeAmount(w.blockedBalance, divisor);
    if (!/^[A-Z0-9]{2,15}$/.test(asset) || free === null || locked === null || seen.has(asset)) throw new Error("Invalid or duplicate Nobitex wallet entry");
    seen.add(asset);
    return { exchange: "nobitex", asset, free, locked };
  });
}

async function syncNow() {
  const cfg = await settings();
  if (!cfg.bridgeToken || (!cfg.wallexKey && !cfg.nobitexToken)) {
    await chrome.storage.local.set({ syncStatus: "ابتدا توکن پل و حداقل یک کلید فقط‌خواندنی را وارد کنید." });
    return { ok: false, error: "missing_settings" };
  }

  try {
    const results = await Promise.allSettled([
      readWallex(cfg.wallexKey),
      readNobitex(cfg.nobitexToken)
    ]);
    const balances = [];
    const errors = [];
    if (results[0].status === "fulfilled") balances.push(...results[0].value);
    else errors.push("والکس: " + results[0].reason.message);
    if (results[1].status === "fulfilled") balances.push(...results[1].value);
    else errors.push("نوبیتکس: " + results[1].reason.message);

    if (!balances.length) throw new Error(errors.join(" | ") || "هیچ موجودی دریافت نشد");

    const res = await fetch(DASHBOARD + "/api/bridge", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-arbix-bridge-token": cfg.bridgeToken
      },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({ action: "balance_sync", balances })
    });
    const response = await readJsonBounded(res, 64 * 1024).catch(() => ({}));
    if (!res.ok || response.ok !== true || !Number.isSafeInteger(response.updatedCount) || response.updatedCount < 0 || response.updatedCount > 1000) {
      const message = typeof response.error === "string" ? response.error.slice(0, 300) : "Bridge HTTP " + res.status;
      throw new Error(message);
    }

    const now = new Date().toLocaleString("fa-IR");
    const status = "همگام‌سازی شد: " + response.updatedCount + " دارایی" + (errors.length ? "؛ " + errors.join(" | ").slice(0, 500) : "");
    await chrome.storage.local.set({ syncStatus: status, syncTime: now });
    return { ok: true, updatedCount: response.updatedCount, errors };
  } catch (e) {
    const message = String(e?.message || "unknown").slice(0, 500);
    await chrome.storage.local.set({ syncStatus: "خطا: " + message, syncTime: new Date().toLocaleString("fa-IR") });
    return { ok: false, error: message };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "ARBIX_SYNC_NOW") {
    syncNow().then(sendResponse);
    return true;
  }
});

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("arbixWalletSync", { periodInMinutes: 5 });
});
chrome.runtime.onStartup.addListener(() => syncNow());
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === "arbixWalletSync") syncNow();
});
`;

  const popupHtml = `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
body{width:320px;padding:14px;margin:0;background:#0b1220;color:#e5edf7;font:13px Tahoma,sans-serif}
h3{margin:0 0 8px;color:#5eead4;font-size:15px}
p{line-height:1.8;color:#aab8cc;font-size:11px}
label{display:block;margin-top:10px;color:#cbd5e1}
input{box-sizing:border-box;width:100%;margin-top:5px;padding:9px;border:1px solid #334155;border-radius:7px;background:#111c2e;color:white;direction:ltr}
button{width:100%;padding:10px;margin-top:12px;border:0;border-radius:7px;background:#14b8a6;color:#042f2e;font-weight:bold}
#status{margin-top:12px;padding:9px;border:1px solid #334155;border-radius:7px;line-height:1.8;overflow-wrap:anywhere}
.small{font-size:10px;color:#94a3b8}
</style>
</head>
<body>
<h3>Arbix Pro — همگام‌سازی فقط‌خواندنی</h3>
<p>این افزونه فقط موجودی آزاد و مسدود والکس و نوبیتکس را می‌خواند. هیچ مجوز سفارش‌گذاری یا برداشت ندارد. کلیدها فقط در حافظه محلی مرورگر ذخیره می‌شوند.</p>
<label>توکن محرمانه پل (همان ARBIX_BRIDGE_TOKEN در Render)</label>
<input id="bridgeToken" type="password" autocomplete="off">
<p>از مقدار تصادفی ۳۲ تا ۵۱۲ نویسه‌ای شامل حروف، عدد، _ یا - استفاده کنید.</p>
<label>کلید API فقط‌خواندنی والکس</label>
<input id="wallexKey" type="password" autocomplete="off">
<label>توکن API فقط‌خواندنی نوبیتکس</label>
<input id="nobitexToken" type="password" autocomplete="off">
<button id="save">ذخیره تنظیمات روی همین دستگاه</button>
<button id="sync">خواندن و همگام‌سازی موجودی اکنون</button>
<div id="status">هنوز همگام‌سازی انجام نشده است.</div>
<p class="small">سرور مقصد: arbix-pro-bot.onrender.com · فاصله خودکار: ۵ دقیقه</p>
<script src="popup.js"></script>
</body>
</html>`;

  const popupJs = `
const $ = id => document.getElementById(id);
chrome.storage.local.get(["bridgeToken","wallexKey","nobitexToken","syncStatus","syncTime"], v => {
  $("bridgeToken").value = v.bridgeToken || "";
  $("wallexKey").value = v.wallexKey || "";
  $("nobitexToken").value = v.nobitexToken || "";
  $("status").textContent = [v.syncStatus || "تنظیمات را وارد کنید.", v.syncTime || ""].filter(Boolean).join(" · ");
});
$("save").addEventListener("click", () => {
  chrome.storage.local.set({
    bridgeToken: $("bridgeToken").value.trim(),
    wallexKey: $("wallexKey").value.trim(),
    nobitexToken: $("nobitexToken").value.trim()
  }, () => { $("status").textContent = "تنظیمات فقط روی همین دستگاه ذخیره شد."; });
});
$("sync").addEventListener("click", async () => {
  $("status").textContent = "در حال خواندن موجودی صرافی‌ها...";
  const saved = await chrome.storage.local.get(["bridgeToken","wallexKey","nobitexToken"]);
  if (!saved.bridgeToken || (!saved.wallexKey && !saved.nobitexToken)) {
    $("status").textContent = "ابتدا تنظیمات را ذخیره کنید.";
    return;
  }
  chrome.runtime.sendMessage({type:"ARBIX_SYNC_NOW"}, result => {
    if (chrome.runtime.lastError) $("status").textContent = "خطا: " + chrome.runtime.lastError.message;
    else $("status").textContent = result?.ok ? "موفق؛ " + result.updatedCount + " دارایی همگام شد." : "ناموفق: " + (result?.error || "خطای نامشخص");
  });
});
`;

  try {
    await Promise.all([
      fs.writeFile(path.join(workDir, "manifest.json"), JSON.stringify(manifest, null, 2), "utf8"),
      fs.writeFile(path.join(workDir, "background.js"), backgroundJs, "utf8"),
      fs.writeFile(path.join(workDir, "popup.html"), popupHtml, "utf8"),
      fs.writeFile(path.join(workDir, "popup.js"), popupJs, "utf8")
    ]);
    await execFileAsync("zip", ["-qr", zipPath, "."], { cwd: workDir, timeout: 20000 });
    const bytes = await fs.readFile(zipPath);
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="arbix-readonly-wallet-bridge.zip"',
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    console.error("Read-only bridge package generation failed:", safeErrorCategory(error));
    return NextResponse.json({ ok: false, error: "ساخت افزونه امن ناموفق بود" }, { status: 500 });
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    await fs.unlink(zipPath).catch(() => {});
  }
}
