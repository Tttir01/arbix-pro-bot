import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { ensureArbixSeeded } from "@/lib/seed";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

/**
 * Generates a ready-to-install Manifest V3 Extension (.zip) for Android "Kiwi Browser"
 * (and Desktop Chrome/Edge).
 * Because browser extensions with host_permissions bypass CORS restrictions completely,
 * installing this ZIP in Kiwi Browser on Android turns the phone into a full LIVE exchange
 * execution bridge for Wallex & Nobitex — ZERO Termux or Linux commands required!
 */
export async function GET(request: NextRequest) {
  await ensureArbixSeeded();
  const [cfg] = await db.select().from(arbixConfig).limit(1);

  const proto = request.headers.get("x-forwarded-proto") || "https";
  const host =
    request.headers.get("x-forwarded-host") ||
    request.headers.get("host") ||
    "localhost:3000";
  const dashboardUrl = `${proto}://${host}`;
  const bridgeToken = cfg?.bridgeAuthToken ?? "";

  const extDir = `/tmp/arbix-kiwi-ext-${Date.now()}`;
  const zipPath = `/tmp/arbix-kiwi-ext-${Date.now()}.zip`;

  try {
    await fs.mkdir(extDir, { recursive: true });

    const manifestJson = {
      manifest_version: 3,
      name: "Arbix Pro — پل مستقیم والکس و نوبیتکس (مخصوص Kiwi Browser)",
      version: "1.0.0",
      description:
        "اتصال مستقیم و بدون محدودیت CORS گوشی اندروید (Kiwi Browser) به صرافی والکس و نوبیتکس برای اجرای سفارش‌های واقعی آربیتراژ",
      permissions: ["alarms", "storage"],
      host_permissions: [
        "https://api.wallex.ir/*",
        "https://apiv2.nobitex.ir/*",
        `${dashboardUrl}/*`,
      ],
      background: {
        service_worker: "background.js",
      },
      action: {
        default_popup: "popup.html",
        default_title: "Arbix Pro Iran Bridge",
      },
    };

    const backgroundJs = `
const DEFAULT_DASHBOARD = "${dashboardUrl}";
const BRIDGE_TOKEN = "${bridgeToken}";
const COINS = ["LTC", "TRX", "TON", "XRP", "SOL", "ETH", "BTC", "DOGE"];

let cachedCreds = { wallexApiKey: "", nobitexApiToken: "" };
let tick = 0;

async function getDashboardUrl() {
  const st = await chrome.storage.local.get(["dashboardUrl"]);
  return (st.dashboardUrl || DEFAULT_DASHBOARD).replace(/\\/+$/, "");
}

async function fetchBalances() {
  const balances = [];
  if (cachedCreds.wallexApiKey) {
    try {
      const r = await fetch("https://api.wallex.ir/v1/account/balances", {
        headers: { "X-API-Key": cachedCreds.wallexApiKey, Accept: "application/json" }
      });
      if (r.ok) {
        const j = await r.json();
        for (const [k, v] of Object.entries(j?.result?.balances || {})) {
          balances.push({
            exchange: "wallex",
            asset: k === "TMN" ? "IRT" : k.toUpperCase(),
            free: Number(v?.value || 0),
            locked: Number(v?.locked || 0)
          });
        }
      }
    } catch {}
  }
  if (cachedCreds.nobitexApiToken) {
    try {
      const r = await fetch("https://apiv2.nobitex.ir/users/wallets/list", {
        headers: { Authorization: "Token " + cachedCreds.nobitexApiToken, Accept: "application/json" }
      });
      if (r.ok) {
        const j = await r.json();
        for (const w of j?.wallets || []) {
          const cur = String(w.currency || "").toUpperCase();
          const div = cur === "RLS" ? 10 : 1;
          balances.push({
            exchange: "nobitex",
            asset: cur === "RLS" ? "IRT" : cur,
            free: Number(w.activeBalance || 0) / div,
            locked: Number(w.blockedBalance || 0) / div
          });
        }
      }
    } catch {}
  }
  return balances;
}

async function fetchQuotes() {
  const quotes = { wallexCoinIrt: {}, wallexCoinUsdt: {}, nobitexCoinIrt: {}, nobitexCoinUsdt: {} };
  try {
    const [wRes, nRes] = await Promise.allSettled([
      fetch("https://api.wallex.ir/v1/markets"),
      fetch("https://apiv2.nobitex.ir/market/stats?srcCurrency=usdt,ltc,trx,ton,xrp,sol,eth,btc,doge&dstCurrency=rls,usdt")
    ]);
    if (wRes.status === "fulfilled" && wRes.value.ok) {
      const j = await wRes.value.json();
      const syms = j?.result?.symbols || {};
      const u = syms["USDTTMN"]?.stats;
      if (u?.bidPrice) {
        quotes.wallexUsdtIrt = { bid: Math.round(Number(u.bidPrice)), ask: Math.round(Number(u.askPrice)), last: Math.round(Number(u.lastPrice || u.bidPrice)) };
      }
      for (const c of COINS) {
        const sIrt = syms[c + "TMN"]?.stats;
        if (sIrt?.bidPrice) quotes.wallexCoinIrt[c] = { bid: Math.round(Number(sIrt.bidPrice)), ask: Math.round(Number(sIrt.askPrice)), last: Math.round(Number(sIrt.lastPrice || sIrt.bidPrice)) };
        const sU = syms[c + "USDT"]?.stats;
        if (sU?.bidPrice) quotes.wallexCoinUsdt[c] = { bid: Number(sU.bidPrice), ask: Number(sU.askPrice), last: Number(sU.lastPrice || sU.bidPrice) };
      }
    }
    if (nRes.status === "fulfilled" && nRes.value.ok) {
      const j = await nRes.value.json();
      const st = j?.stats || {};
      if (st["usdt-rls"]?.bestBuy) {
        quotes.nobitexUsdtIrt = { bid: Math.round(Number(st["usdt-rls"].bestBuy) / 10), ask: Math.round(Number(st["usdt-rls"].bestSell) / 10), last: Math.round(Number(st["usdt-rls"].latest || st["usdt-rls"].bestBuy) / 10) };
      }
      for (const c of COINS) {
        const low = c.toLowerCase();
        if (st[low + "-rls"]?.bestBuy) quotes.nobitexCoinIrt[c] = { bid: Math.round(Number(st[low + "-rls"].bestBuy) / 10), ask: Math.round(Number(st[low + "-rls"].bestSell) / 10), last: Math.round(Number(st[low + "-rls"].latest || st[low + "-rls"].bestBuy) / 10) };
        if (st[low + "-usdt"]?.bestBuy) quotes.nobitexCoinUsdt[c] = { bid: Number(st[low + "-usdt"].bestBuy), ask: Number(st[low + "-usdt"].bestSell), last: Number(st[low + "-usdt"].latest || st[low + "-usdt"].bestBuy) };
      }
    }
  } catch {}
  return quotes;
}

async function executeLeg(leg, qty) {
  if (leg.exchange === "wallex") {
    const [b, q] = leg.pair.toUpperCase().split("/");
    const symbol = b + (q === "IRT" ? "TMN" : q);
    const r = await fetch("https://api.wallex.ir/v1/account/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": cachedCreds.wallexApiKey },
      body: JSON.stringify({ symbol, type: "MARKET", side: leg.side, quantity: String(Number(qty.toFixed(6))) })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) throw new Error("والکس: " + (j.message || r.status));
    return "WLX-" + (j?.result?.id || Date.now());
  } else {
    const [b, q] = leg.pair.toLowerCase().split("/");
    const isRls = q === "irt";
    const r = await fetch("https://apiv2.nobitex.ir/market/orders/add", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Token " + cachedCreds.nobitexApiToken },
      body: JSON.stringify({ type: leg.side.toLowerCase(), execution: "market", srcCurrency: b, dstCurrency: isRls ? "rls" : q, amount: String(Number(qty.toFixed(6))), price: isRls ? Math.round(leg.price * 10) : leg.price })
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.status !== "ok" || !j.order?.id) throw new Error("نوبیتکس: " + (j.message || j.code || r.status));
    return "NBX-" + j.order.id;
  }
}

async function runSyncPulse() {
  try {
    const baseUrl = await getDashboardUrl();
    const [balances, quotes] = await Promise.all([
      tick % 3 === 0 ? fetchBalances() : Promise.resolve(undefined),
      fetchQuotes()
    ]);

    const res = await fetch(baseUrl + "/api/bridge", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-arbix-bridge-token": BRIDGE_TOKEN },
      body: JSON.stringify({ action: "heartbeat", balances, quotes })
    });

    if (res.ok) {
      const data = await res.json();
      if (data.credentials) cachedCreds = data.credentials;
      await chrome.storage.local.set({ lastStatus: "🟢 متصل و آماده اجرای سفارش واقعی", lastTime: new Date().toLocaleTimeString("fa-IR") });

      for (const order of data.pendingOrders || []) {
        const t0 = Date.now();
        try {
          const legs = JSON.parse(order.legsJson || "[]");
          const orderIds = [];
          let running = order.capitalIrt;
          for (const leg of legs) {
            const qty = leg.side === "BUY" ? running / Math.max(0.00001, leg.price) : running;
            const oid = await executeLeg(leg, qty);
            orderIds.push(oid);
            running = leg.side === "BUY" ? qty : running * leg.price;
          }
          await fetch(baseUrl + "/api/bridge", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-arbix-bridge-token": BRIDGE_TOKEN },
            body: JSON.stringify({ action: "order_result", queueId: order.id, success: true, orderIds, executionMs: Date.now() - t0 })
          });
        } catch (err) {
          await fetch(baseUrl + "/api/bridge", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-arbix-bridge-token": BRIDGE_TOKEN },
            body: JSON.stringify({ action: "order_result", queueId: order.id, success: false, errorMessage: err.message, executionMs: Date.now() - t0 })
          });
        }
      }
      tick++;
    }
  } catch (e) {
    await chrome.storage.local.set({ lastStatus: "🟠 در حال تلاش برای اتصال..." });
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("arbixPulse", { periodInMinutes: 0.25 });
  runSyncPulse();
});
chrome.alarms.onAlarm.addListener(() => runSyncPulse());
setInterval(runSyncPulse, 3500);
`;

    const popupHtml = `<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
  <meta charset="utf-8" />
  <style>
    body { width: 290px; background: #070B14; color: #F1F5F9; font-family: Tahoma, sans-serif; padding: 14px; margin: 0; }
    h3 { margin: 0 0 8px; color: #34D399; font-size: 14px; }
    .box { background: #0E1726; border: 1px solid #1E293B; border-radius: 10px; padding: 10px; font-size: 12px; line-height: 1.7; }
    input { width: 100%; box-sizing: border-box; margin-top: 6px; padding: 6px; border-radius: 6px; border: 1px solid #334155; background: #070B14; color: #fff; direction: ltr; font-size: 11px; }
    button { width: 100%; margin-top: 8px; padding: 8px; border: 0; border-radius: 8px; background: #10B981; color: #020617; font-weight: bold; cursor: pointer; }
  </style>
</head>
<body>
  <h3>Arbix Pro — پل مرورگر کیوی</h3>
  <div class="box">
    <div id="st">در حال بررسی وضعیت...</div>
    <div id="tm" style="color:#94A3B8;font-size:11px;margin-top:4px;"></div>
  </div>
  <div style="margin-top:10px;font-size:11px;color:#CBD5E1;">آدرس داشبورد شما (در صورت تغییر سرور):</div>
  <input id="urlInput" type="url" value="${dashboardUrl}" />
  <button id="saveBtn">ذخیره و اتصال مجدد</button>
  <script src="popup.js"></script>
</body>
</html>`;

    const popupJs = `
chrome.storage.local.get(["lastStatus", "lastTime", "dashboardUrl"], (res) => {
  document.getElementById("st").textContent = res.lastStatus || "🟢 فعال";
  if (res.lastTime) document.getElementById("tm").textContent = "آخرین ضربان: " + res.lastTime;
  if (res.dashboardUrl) document.getElementById("urlInput").value = res.dashboardUrl;
});
document.getElementById("saveBtn").addEventListener("click", () => {
  const val = document.getElementById("urlInput").value.trim();
  chrome.storage.local.set({ dashboardUrl: val }, () => {
    document.getElementById("st").textContent = "✅ آدرس جدید ذخیره شد!";
  });
});
`;

    await Promise.all([
      fs.writeFile(
        path.join(extDir, "manifest.json"),
        JSON.stringify(manifestJson, null, 2),
        "utf8"
      ),
      fs.writeFile(path.join(extDir, "background.js"), backgroundJs, "utf8"),
      fs.writeFile(path.join(extDir, "popup.html"), popupHtml, "utf8"),
      fs.writeFile(path.join(extDir, "popup.js"), popupJs, "utf8"),
    ]);

    await execFileAsync("zip", ["-rq", zipPath, "."], {
      cwd: extDir,
      timeout: 15_000,
    });

    const buffer = await fs.readFile(zipPath);
    await fs.rm(extDir, { recursive: true, force: true }).catch(() => {});
    await fs.unlink(zipPath).catch(() => {});

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition":
          'attachment; filename="arbix-kiwi-browser-extension.zip"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    await fs.rm(extDir, { recursive: true, force: true }).catch(() => {});
    await fs.unlink(zipPath).catch(() => {});
    console.error("GET /api/bridge/kiwi-extension error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در ساخت افزونه Kiwi Browser" },
      { status: 500 }
    );
  }
}
