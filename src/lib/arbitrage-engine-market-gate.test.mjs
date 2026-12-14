import test from "node:test";
import assert from "node:assert/strict";
import { ARBIX_COINS, computeArbixSnapshot } from "./arbitrage-engine.ts";

const response = (body) => new Response(JSON.stringify(body), { status: 200 });

test("scanner suppresses computed ticker/model candidates until source time and L2 are verified", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("kucoin")) {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      return response({
        data: {
          ticker: ARBIX_COINS.map((coin) => ({
            symbol: `${coin.symbol}-USDT`,
            buy: "1.11",
            sell: "1.111",
            last: "1.1105",
          })),
        },
      });
    }
    if (href.includes("wallex")) {
      const symbols = {
        USDTTMN: { stats: { bidPrice: "89990", askPrice: "90010", lastPrice: "90000" } },
      };
      for (const coin of ARBIX_COINS) {
        symbols[`${coin.symbol}TMN`] = {
          stats: { bidPrice: "100000", askPrice: "100010", lastPrice: "100005" },
        };
        symbols[`${coin.symbol}USDT`] = {
          stats: { bidPrice: "1.11", askPrice: "1.111", lastPrice: "1.1105" },
        };
      }
      return response({ result: { symbols } });
    }

    const stats = {
      "usdt-rls": { bestBuy: "899900", bestSell: "900100", latest: "900000" },
    };
    for (const coin of ARBIX_COINS) {
      const symbol = coin.symbol.toLowerCase();
      stats[`${symbol}-rls`] = { bestBuy: "999900", bestSell: "1000100", latest: "1000000" };
      stats[`${symbol}-usdt`] = { bestBuy: "1.11", bestSell: "1.111", latest: "1.1105" };
    }
    return response({ stats });
  };

  try {
    const scanStartedAt = Date.now();
    const snapshot = await computeArbixSnapshot(
      {
        tradingMode: "PAPER",
        defaultCapitalIrt: 100_000,
        syncCoinCapitalsToGlobal: true,
        enableTriangularWallex: true,
        enableTriangularNobitex: true,
        enableTwoWay: true,
        wallexIrtFeePct: 0.2,
        wallexUsdtFeePct: 0.13,
        nobitexIrtFeePct: 0.22,
        nobitexUsdtFeePct: 0.13,
        minNetProfitPct: 0.25,
      },
      []
    );

    assert.equal(snapshot.marketDataQuality.estimatedQuoteCount, 0);
    assert.equal(snapshot.marketDataQuality.opportunityReportingEligible, false);
    assert.equal(snapshot.marketDataQuality.sourceTimestampVerified, false);
    assert.equal(snapshot.marketDataQuality.orderBookDepth, "MODELED_ESTIMATE");
    const scanDurationMs = Date.now() - scanStartedAt;
    assert.ok(
      snapshot.stats.wallexLatencyMs < scanDurationMs - 500,
      "Wallex latency must exclude the deliberately slower KuCoin response"
    );
    assert.ok(
      snapshot.stats.nobitexLatencyMs < scanDurationMs - 500,
      "Nobitex latency must exclude the deliberately slower KuCoin response"
    );
    assert.ok(snapshot.stats.suppressedOpportunityCount > 0);
    assert.deepEqual(snapshot.triangularOpportunities, []);
    assert.deepEqual(snapshot.twoWayOpportunities, []);
    assert.deepEqual(snapshot.marketMatrix, []);
    assert.equal(snapshot.stats.profitableTriangular, 0);
    assert.equal(snapshot.stats.profitableTwoWay, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
