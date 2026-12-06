import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixConfig } from "@/db/schema";
import { ensureArbixSeeded } from "@/lib/seed";

export const dynamic = "force-dynamic";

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

  const scriptContent = `#!/usr/bin/env node
/**
 * ============================================================================
 * Arbix Pro — Iran Local Execution Bridge (پل اجرایی مستقیم والکس و نوبیتکس)
 * ============================================================================
 * چرا به این اسکریپت نیاز است؟
 * سرورهای ابری خارج از ایران توسط فایروال جغرافیایی (Geo-IP) نوبیتکس و والکس مسدود هستند.
 * با اجرای این فایل سبک روی کامپیوتر شخصی خود در ایران (بدون نیاز به نصب هیچ پکیجی، فقط Node.js 18+):
 *   1) موجودی واقعی حساب والکس و نوبیتکس شما در داشبورد همگام‌سازی می‌شود.
 *   2) سفارش‌های حالت واقعی (LIVE) مستقیماً از IP ایران شما در صرافی ثبت شده و سود واقعی در حساب می‌نشیند.
 *
 * نحوه اجرا در ترمینال یا CMD ویندوز:
 *   node arbix-iran-bridge.mjs
 */

const DASHBOARD_URL = "${dashboardUrl}";
const BRIDGE_TOKEN = "${bridgeToken}";

console.log("🚀 Arbix Pro Iran Bridge starting...");
console.log("🔗 Connected Dashboard:", DASHBOARD_URL);

async function fetchRealBalances(wallexKey, nobitexToken) {
  const balances = [];

  if (wallexKey) {
    try {
      const r = await fetch("https://api.wallex.ir/v1/account/balances", {
        headers: { "X-API-Key": wallexKey, Accept: "application/json" },
        signal: AbortSignal.timeout(4000),
      });
      if (r.ok) {
        const j = await r.json();
        const map = j?.result?.balances || {};
        for (const [k, v] of Object.entries(map)) {
          const asset = k === "TMN" ? "IRT" : k.toUpperCase();
          balances.push({
            exchange: "wallex",
            asset,
            free: Number(v?.value || 0),
            locked: Number(v?.locked || 0),
          });
        }
      }
    } catch (e) {
      console.warn("⚠️ Wallex balance sync warning:", e.message);
    }
  }

  if (nobitexToken) {
    try {
      const r = await fetch("https://apiv2.nobitex.ir/users/wallets/list", {
        headers: { Authorization: "Token " + nobitexToken, Accept: "application/json" },
        signal: AbortSignal.timeout(4000),
      });
      if (r.ok) {
        const j = await r.json();
        for (const w of j?.wallets || []) {
          const cur = String(w.currency || "").toUpperCase();
          const asset = cur === "RLS" ? "IRT" : cur;
          const div = cur === "RLS" ? 10 : 1;
          balances.push({
            exchange: "nobitex",
            asset,
            free: Number(w.activeBalance || 0) / div,
            locked: Number(w.blockedBalance || 0) / div,
          });
        }
      }
    } catch (e) {
      console.warn("⚠️ Nobitex balance sync warning:", e.message);
    }
  }

  return balances;
}

async function executeOrderLeg(leg, qty, creds) {
  if (leg.exchange === "wallex") {
    const [base, quote] = leg.pair.toUpperCase().split("/");
    const symbol = base + (quote === "IRT" ? "TMN" : quote);
    const r = await fetch("https://api.wallex.ir/v1/account/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": creds.wallexApiKey,
      },
      body: JSON.stringify({
        symbol,
        type: "MARKET",
        side: leg.side,
        quantity: String(Number(qty.toFixed(6))),
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.success === false) {
      throw new Error("والکس: " + (j.message || "HTTP " + r.status));
    }
    return "WLX-" + (j?.result?.id || j?.result?.clientOrderId || Date.now());
  } else {
    const [base, quote] = leg.pair.toLowerCase().split("/");
    const isRls = quote === "irt";
    const r = await fetch("https://apiv2.nobitex.ir/market/orders/add", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Token " + creds.nobitexApiToken,
      },
      body: JSON.stringify({
        type: leg.side.toLowerCase(),
        execution: "market",
        srcCurrency: base,
        dstCurrency: isRls ? "rls" : quote,
        amount: String(Number(qty.toFixed(6))),
        price: isRls ? Math.round(leg.price * 10) : leg.price,
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.status !== "ok" || !j.order?.id) {
      throw new Error("نوبیتکس: " + (j.message || j.code || "HTTP " + r.status));
    }
    return "NBX-" + j.order.id;
  }
}

const COINS = ["LTC", "TRX", "TON", "XRP", "SOL", "ETH", "BTC", "DOGE"];

async function fetchLiveIranQuotes() {
  const quotes = {
    wallexCoinIrt: {},
    wallexCoinUsdt: {},
    nobitexCoinIrt: {},
    nobitexCoinUsdt: {},
  };
  try {
    const [wRes, nRes] = await Promise.allSettled([
      fetch("https://api.wallex.ir/v1/markets", { signal: AbortSignal.timeout(2500) }),
      fetch("https://apiv2.nobitex.ir/market/stats?srcCurrency=usdt,ltc,trx,ton,xrp,sol,eth,btc,doge&dstCurrency=rls,usdt", { signal: AbortSignal.timeout(2500) }),
    ]);

    if (wRes.status === "fulfilled" && wRes.value.ok) {
      const j = await wRes.value.json();
      const syms = j?.result?.symbols || {};
      const u = syms["USDTTMN"]?.stats;
      if (u?.bidPrice && u?.askPrice) {
        quotes.wallexUsdtIrt = {
          bid: Math.round(Number(u.bidPrice)),
          ask: Math.round(Number(u.askPrice)),
          last: Math.round(Number(u.lastPrice) || Number(u.bidPrice)),
        };
      }
      for (const c of COINS) {
        const sIrt = syms[c + "TMN"]?.stats;
        if (sIrt?.bidPrice && sIrt?.askPrice) {
          quotes.wallexCoinIrt[c] = {
            bid: Math.round(Number(sIrt.bidPrice)),
            ask: Math.round(Number(sIrt.askPrice)),
            last: Math.round(Number(sIrt.lastPrice) || Number(sIrt.bidPrice)),
          };
        }
        const sUsdt = syms[c + "USDT"]?.stats;
        if (sUsdt?.bidPrice && sUsdt?.askPrice) {
          quotes.wallexCoinUsdt[c] = {
            bid: Number(sUsdt.bidPrice),
            ask: Number(sUsdt.askPrice),
            last: Number(sUsdt.lastPrice) || Number(sUsdt.bidPrice),
          };
        }
      }
    }

    if (nRes.status === "fulfilled" && nRes.value.ok) {
      const j = await nRes.value.json();
      const st = j?.stats || {};
      if (st["usdt-rls"]?.bestBuy) {
        quotes.nobitexUsdtIrt = {
          bid: Math.round(Number(st["usdt-rls"].bestBuy) / 10),
          ask: Math.round(Number(st["usdt-rls"].bestSell) / 10),
          last: Math.round(Number(st["usdt-rls"].latest || st["usdt-rls"].bestBuy) / 10),
        };
      }
      for (const c of COINS) {
        const low = c.toLowerCase();
        if (st[low + "-rls"]?.bestBuy) {
          quotes.nobitexCoinIrt[c] = {
            bid: Math.round(Number(st[low + "-rls"].bestBuy) / 10),
            ask: Math.round(Number(st[low + "-rls"].bestSell) / 10),
            last: Math.round(Number(st[low + "-rls"].latest || st[low + "-rls"].bestBuy) / 10),
          };
        }
        if (st[low + "-usdt"]?.bestBuy) {
          quotes.nobitexCoinUsdt[c] = {
            bid: Number(st[low + "-usdt"].bestBuy),
            ask: Number(st[low + "-usdt"].bestSell),
            last: Number(st[low + "-usdt"].latest || st[low + "-usdt"].bestBuy),
          };
        }
      }
    }
  } catch {}
  return quotes;
}

let cachedCreds = { wallexApiKey: "", nobitexApiToken: "" };
let tickCount = 0;

async function loop() {
  while (true) {
    try {
      const syncBalancesNow = tickCount % 4 === 0 && (cachedCreds.wallexApiKey || cachedCreds.nobitexApiToken);
      const [balances, quotes] = await Promise.all([
        syncBalancesNow
          ? fetchRealBalances(cachedCreds.wallexApiKey, cachedCreds.nobitexApiToken)
          : Promise.resolve(undefined),
        fetchLiveIranQuotes(),
      ]);

      const res = await fetch(DASHBOARD_URL + "/api/bridge", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-arbix-bridge-token": BRIDGE_TOKEN,
        },
        body: JSON.stringify({ action: "heartbeat", balances, quotes }),
        signal: AbortSignal.timeout(6000),
      });

      if (res.ok) {
        const data = await res.json();
        if (data.credentials) cachedCreds = data.credentials;
        if (tickCount === 0) {
          console.log("✅ پل اجرایی ایران با موفقیت به داشبورد متصل شد! آماده دریافت سفارش‌های LIVE...");
        }

        for (const order of data.pendingOrders || []) {
          console.log("⚡️ اجرای سفارش واقعی:", order.strategyLabel, order.path, order.capitalIrt, "تومان");
          const t0 = Date.now();
          try {
            const legs = JSON.parse(order.legsJson || "[]");
            const orderIds = [];
            let running = order.capitalIrt;

            for (const leg of legs) {
              const qty = leg.side === "BUY" ? running / Math.max(0.00001, leg.price) : running;
              const oid = await executeOrderLeg(leg, qty, cachedCreds);
              orderIds.push(oid);
              running = leg.side === "BUY" ? qty : running * leg.price;
            }

            await fetch(DASHBOARD_URL + "/api/bridge", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-arbix-bridge-token": BRIDGE_TOKEN,
              },
              body: JSON.stringify({
                action: "order_result",
                queueId: order.id,
                success: true,
                orderIds,
                executionMs: Date.now() - t0,
              }),
            });
            console.log("✅ سفارش در صرافی ثبت شد:", orderIds.join(" | "));
          } catch (err) {
            console.error("❌ رد سفارش توسط صرافی:", err.message);
            await fetch(DASHBOARD_URL + "/api/bridge", {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-arbix-bridge-token": BRIDGE_TOKEN,
              },
              body: JSON.stringify({
                action: "order_result",
                queueId: order.id,
                success: false,
                errorMessage: err.message,
                executionMs: Date.now() - t0,
              }),
            });
          }
        }
        tickCount++;
      }
    } catch (e) {
      console.warn("⏳ تلاش مجدد برای اتصال به داشبورد...", e.message);
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
}

loop();
`;

  return new NextResponse(scriptContent, {
    status: 200,
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Content-Disposition": 'attachment; filename="arbix-iran-bridge.mjs"',
    },
  });
}
