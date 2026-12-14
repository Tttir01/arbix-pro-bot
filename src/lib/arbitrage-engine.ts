import {
  ArbixCoinRuleRow,
  ArbixConfigRow,
  ExchangeBalanceRow,
} from "@/db/schema";
import {
  formatCompactIrt,
  MIN_EXCHANGE_CAPITAL_IRT,
  MIN_TRIANGULAR_USDT_LEG_IRT,
} from "./format";
import {
  normalizeMarketQuote,
  summarizeMarketDataQuality,
  type MarketDataQuality,
} from "./market-data-quality";
import { cancelResponseBody, readBoundedJson } from "./bounded-json";

export type ExchangeId = "wallex" | "nobitex";

export interface SupportedCoin {
  symbol: string;
  nameFa: string;
  fallbackUsdt: number;
  baseDepthIrt: number;
}

export const ARBIX_COINS: SupportedCoin[] = [
  {
    symbol: "LTC",
    nameFa: "لایت‌کوین",
    fallbackUsdt: 82.4,
    baseDepthIrt: 1_950_000_000,
  },
  {
    symbol: "TRX",
    nameFa: "ترون",
    fallbackUsdt: 0.238,
    baseDepthIrt: 2_600_000_000,
  },
  {
    symbol: "TON",
    nameFa: "تون‌کوین",
    fallbackUsdt: 3.68,
    baseDepthIrt: 2_100_000_000,
  },
  {
    symbol: "XRP",
    nameFa: "ریپل",
    fallbackUsdt: 2.14,
    baseDepthIrt: 2_850_000_000,
  },
  {
    symbol: "SOL",
    nameFa: "سولانا",
    fallbackUsdt: 134.5,
    baseDepthIrt: 2_250_000_000,
  },
  {
    symbol: "ETH",
    nameFa: "اتریوم",
    fallbackUsdt: 1890.0,
    baseDepthIrt: 3_400_000_000,
  },
  {
    symbol: "BTC",
    nameFa: "بیت‌کوین",
    fallbackUsdt: 84200.0,
    baseDepthIrt: 4_800_000_000,
  },
  {
    symbol: "DOGE",
    nameFa: "دوج‌کوین",
    fallbackUsdt: 0.172,
    baseDepthIrt: 1_650_000_000,
  },
];

export interface PairQuote {
  bid: number;
  ask: number;
  last: number;
  depthIrt: number;
}

export interface ExchangeMarketBook {
  usdtIrt: PairQuote;
  coinIrt: Record<string, PairQuote>;
  coinUsdt: Record<string, PairQuote>;
  latencyMs: number;
}

export interface DepthLadderLevel {
  level: number;
  price: number;
  volumeAsset: number;
  valueIrt: number;
  cumulativeIrt: number;
}

export interface OrderLegDetail {
  step: number;
  exchange: ExchangeId;
  exchangeFa: string;
  pair: string;
  side: "BUY" | "SELL";
  sideFa: string;
  price: number;
  vwapPrice?: number;
  feePct: number;
  description: string;
}

export interface ArbixOpportunity {
  id: string;
  strategyType: "triangular_wallex" | "triangular_nobitex" | "twoway";
  strategyLabel: string; // e.g. "مثلثی (والکس)" | "مثلثی (نوبیتکس)" | "دوطرفه (والکس ↔ نوبیتکس)"
  directionTag: string; // e.g. "مستقیم" | "معکوس" | "والکس ← نوبیتکس"
  exchangePrimary: ExchangeId;
  exchangeSecondary?: ExchangeId;
  coin: string;
  coinNameFa: string;
  isPinned: boolean;
  autoBotAllowed: boolean;
  effectiveMinProfitPct: number;
  path: string; // e.g. "IRT → LTC → USDT → IRT"
  capitalIrt: number;
  grossSpreadPct: number;
  grossProfitIrt: number;
  totalFeePct: number;
  totalFeeIrt: number;
  slippagePct: number;
  slippageIrt: number;
  netProfitIrt: number;
  netProfitPct: number;
  estimatedExecutionMs: number;
  minOrderIrt: number;
  meetsExchangeMinOrder: boolean;
  inventoryReady: boolean;
  inventoryNote: string;
  legs: OrderLegDetail[];
  asksLadder: DepthLadderLevel[];
  bidsLadder: DepthLadderLevel[];
}

export interface HeatmapCellInfo {
  opportunityId: string | null;
  netProfitPct: number | null;
  netProfitIrt: number | null;
  directionTag: string;
}

export interface SpreadHeatmapRow {
  coin: string;
  nameFa: string;
  isPinned: boolean;
  wallexTri: HeatmapCellInfo;
  nobitexTri: HeatmapCellInfo;
  twoWay: HeatmapCellInfo;
}

export interface MarketComparisonRow {
  coin: string;
  nameFa: string;
  globalUsdt: number;
  wallexIrtAsk: number;
  wallexIrtBid: number;
  nobitexIrtAsk: number;
  nobitexIrtBid: number;
  wallexUsdtBid: number;
  wallexUsdtAsk: number;
  nobitexUsdtBid: number;
  nobitexUsdtAsk: number;
  twoWaySpreadPct: number;
  bestDirection: string;
}

export interface ArbixScannerSnapshot {
  timestamp: string;
  feedLatencyMs: number;
  marketDataQuality: MarketDataQuality;
  wallexUsdtIrt: PairQuote;
  nobitexUsdtIrt: PairQuote;
  usdtDiffToman: number;
  triangularOpportunities: ArbixOpportunity[];
  twoWayOpportunities: ArbixOpportunity[];
  heatmapRows: SpreadHeatmapRow[];
  marketMatrix: MarketComparisonRow[];
  /** Indicative live IRT prices for portfolio valuation; independent of arbitrage eligibility. */
  portfolioIrtPrices: Record<string, number>;
  stats: {
    totalScannedRoutes: number;
    suppressedOpportunityCount: number;
    profitableTriangular: number;
    profitableTwoWay: number;
    bestOverallProfitIrt: number;
    bestOverallProfitPct: number;
    wallexLatencyMs: number;
    nobitexLatencyMs: number;
    wallexLatencyMeasured: boolean;
    nobitexLatencyMeasured: boolean;
  };
}

interface SimpleQuote {
  bid: number;
  ask: number;
  last: number;
}

interface CachedSpotFeed {
  fetchedAt: number;
  latencyMs: number;
  invalidQuoteCount: number;
  wallexLatencyMs?: number;
  nobitexLatencyMs?: number;
  spotUsdt: Record<string, SimpleQuote>;
  wallexDirectUsdtIrt?: SimpleQuote;
  nobitexDirectUsdtIrt?: SimpleQuote;
  wallexDirectCoinIrt: Record<string, SimpleQuote>;
  wallexDirectCoinUsdt: Record<string, SimpleQuote>;
  nobitexDirectCoinIrt: Record<string, SimpleQuote>;
  nobitexDirectCoinUsdt: Record<string, SimpleQuote>;
}

let cachedFeed: CachedSpotFeed | null = null;

async function readBoundedMarketJson(response: Response): Promise<unknown> {
  const parsed = await readBoundedJson(response, 2 * 1024 * 1024);
  if (!parsed.ok) throw new Error("Market data response was invalid or oversized");
  return parsed.value;
}

function wave(seed: string, bucket: number): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const phase = ((h >>> 0) % 1000) / 1000;
  return (
    Math.sin(bucket * 0.62 + phase * Math.PI * 2) * 0.68 +
    Math.cos(bucket * 0.27 + phase * Math.PI * 5) * 0.32
  );
}

async function fetchHybridSpotPrices(
  wallexBase = "https://api.wallex.ir",
  nobitexBase = "https://apiv2.nobitex.ir",
  bridgeLiveQuotesJson?: string | null,
  bridgeOnline?: boolean
): Promise<CachedSpotFeed> {
  const now = Date.now();
  if (cachedFeed && now - cachedFeed.fetchedAt < 3000) {
    return cachedFeed;
  }

  const start = Date.now();
  const spotUsdt: Record<string, SimpleQuote> = {};
  const wallexDirectCoinIrt: Record<string, SimpleQuote> = {};
  const wallexDirectCoinUsdt: Record<string, SimpleQuote> = {};
  const nobitexDirectCoinIrt: Record<string, SimpleQuote> = {};
  const nobitexDirectCoinUsdt: Record<string, SimpleQuote> = {};

  let wallexDirectUsdtIrt: SimpleQuote | undefined;
  let nobitexDirectUsdtIrt: SimpleQuote | undefined;
  let wallexLatencyMs: number | undefined;
  let nobitexLatencyMs: number | undefined;
  let invalidQuoteCount = 0;
  const acceptQuote = (value: unknown): SimpleQuote | undefined => {
    if (value === undefined || value === null) return undefined;
    const normalized = normalizeMarketQuote(value);
    if (!normalized) invalidQuoteCount++;
    return normalized ?? undefined;
  };

  // 1. If the read-only bridge supplied quotes, validate their shape before use.
  if (bridgeOnline && bridgeLiveQuotesJson) {
    try {
      const parsed = JSON.parse(bridgeLiveQuotesJson) as {
        wallexUsdtIrt?: SimpleQuote;
        nobitexUsdtIrt?: SimpleQuote;
        wallexCoinIrt?: Record<string, SimpleQuote>;
        wallexCoinUsdt?: Record<string, SimpleQuote>;
        nobitexCoinIrt?: Record<string, SimpleQuote>;
        nobitexCoinUsdt?: Record<string, SimpleQuote>;
      };
      wallexDirectUsdtIrt = acceptQuote(parsed.wallexUsdtIrt);
      nobitexDirectUsdtIrt = acceptQuote(parsed.nobitexUsdtIrt);
      for (const [symbol, quote] of Object.entries(parsed.wallexCoinIrt ?? {})) {
        const valid = acceptQuote(quote);
        if (valid) wallexDirectCoinIrt[symbol] = valid;
      }
      for (const [symbol, quote] of Object.entries(parsed.wallexCoinUsdt ?? {})) {
        const valid = acceptQuote(quote);
        if (valid) wallexDirectCoinUsdt[symbol] = valid;
      }
      for (const [symbol, quote] of Object.entries(parsed.nobitexCoinIrt ?? {})) {
        const valid = acceptQuote(quote);
        if (valid) nobitexDirectCoinIrt[symbol] = valid;
      }
      for (const [symbol, quote] of Object.entries(parsed.nobitexCoinUsdt ?? {})) {
        const valid = acceptQuote(quote);
        if (valid) nobitexDirectCoinUsdt[symbol] = valid;
      }
    } catch {
      // ignore malformed bridge quotes
    }
  }

  const cleanWlx = wallexBase.replace(/\/+$/, "");
  const cleanNbx = nobitexBase.replace(/\/+$/, "");
  const srcList = ["usdt", ...ARBIX_COINS.map((c) => c.symbol.toLowerCase())].join(",");

  const tWlx = Date.now();
  const tNbx = Date.now();

  const [kucoinRes, wallexRes, nobitexRes] = await Promise.allSettled([
    fetch("https://api.kucoin.com/api/v1/market/allTickers", {
      redirect: "error",
      signal: AbortSignal.timeout(2200),
      cache: "no-store",
    }),
    fetch(`${cleanWlx}/v1/markets`, {
      redirect: "error",
      signal: AbortSignal.timeout(1300),
      cache: "no-store",
    }).then((response) => {
      wallexLatencyMs = Math.max(8, Date.now() - tWlx);
      return response;
    }),
    fetch(
      `${cleanNbx}/market/stats?srcCurrency=${srcList}&dstCurrency=rls,usdt`,
      {
        redirect: "error",
        signal: AbortSignal.timeout(1300),
        cache: "no-store",
      }
    ).then((response) => {
      nobitexLatencyMs = Math.max(8, Date.now() - tNbx);
      return response;
    }),
  ]);

  for (const result of [kucoinRes, wallexRes, nobitexRes]) {
    if (result.status === "fulfilled" && !result.value.ok) cancelResponseBody(result.value);
  }

  if (kucoinRes.status === "fulfilled" && kucoinRes.value.ok) {
    try {
      const json = (await readBoundedMarketJson(kucoinRes.value)) as {
        data?: {
          ticker?: Array<{
            symbol?: string;
            buy?: string;
            sell?: string;
            last?: string;
          }>;
        };
      };
      const wanted = new Set(ARBIX_COINS.map((c) => `${c.symbol}-USDT`));
      for (const t of json.data?.ticker ?? []) {
        if (t.symbol && wanted.has(t.symbol)) {
          const sym = t.symbol.split("-")[0];
          const quote = acceptQuote({ bid: t.buy, ask: t.sell, last: t.last });
          if (quote) spotUsdt[sym] = quote;
        }
      }
    } catch {
      // Fallback handled seamlessly below
    }
  }

  // Parse Native Wallex /v1/markets (100% live when hosted on Iranian server!)
  if (wallexRes.status === "fulfilled" && wallexRes.value.ok) {
    try {
      const json = (await readBoundedMarketJson(wallexRes.value)) as {
        result?: {
          symbols?: Record<
            string,
            {
              stats?: {
                bidPrice?: string;
                askPrice?: string;
                lastPrice?: string;
              };
            }
          >;
        };
      };
      const symbols = json.result?.symbols ?? {};
      const usdtTmn = symbols["USDTTMN"]?.stats;
      const usdtQuote = usdtTmn
        ? acceptQuote({ bid: usdtTmn.bidPrice, ask: usdtTmn.askPrice, last: usdtTmn.lastPrice })
        : undefined;
      if (usdtQuote && usdtQuote.bid > 30_000 && usdtQuote.ask > 30_000) {
        wallexDirectUsdtIrt = {
          bid: Math.round(usdtQuote.bid),
          ask: Math.round(usdtQuote.ask),
          last: Math.round(usdtQuote.last),
        };
      }

      for (const c of ARBIX_COINS) {
        const stTmn = symbols[`${c.symbol}TMN`]?.stats;
        const quoteIrt = stTmn
          ? acceptQuote({ bid: stTmn.bidPrice, ask: stTmn.askPrice, last: stTmn.lastPrice })
          : undefined;
        if (quoteIrt) {
          wallexDirectCoinIrt[c.symbol] = {
            bid: Math.round(quoteIrt.bid),
            ask: Math.round(quoteIrt.ask),
            last: Math.round(quoteIrt.last),
          };
        }

        const stUsdt = symbols[`${c.symbol}USDT`]?.stats;
        const quoteUsdt = stUsdt
          ? acceptQuote({ bid: stUsdt.bidPrice, ask: stUsdt.askPrice, last: stUsdt.lastPrice })
          : undefined;
        if (quoteUsdt) wallexDirectCoinUsdt[c.symbol] = quoteUsdt;
      }
    } catch {
      // ignore parse error
    }
  }

  // Parse Native Nobitex /market/stats (100% live when hosted on Iranian server!)
  if (nobitexRes.status === "fulfilled" && nobitexRes.value.ok) {
    try {
      const json = (await readBoundedMarketJson(nobitexRes.value)) as {
        stats?: Record<
          string,
          { bestBuy?: string; bestSell?: string; latest?: string }
        >;
      };
      const stats = json.stats ?? {};
      const stUsdt = stats["usdt-rls"];
      const usdtQuote = stUsdt
        ? acceptQuote({
            bid: Number(stUsdt.bestBuy) / 10,
            ask: Number(stUsdt.bestSell) / 10,
            last: Number(stUsdt.latest || 0) / 10,
          })
        : undefined;
      if (usdtQuote && usdtQuote.bid > 30_000 && usdtQuote.ask > 30_000) {
        nobitexDirectUsdtIrt = {
          bid: Math.round(usdtQuote.bid),
          ask: Math.round(usdtQuote.ask),
          last: Math.round(usdtQuote.last),
        };
      }

      for (const c of ARBIX_COINS) {
        const low = c.symbol.toLowerCase();
        const stRls = stats[`${low}-rls`];
        const quoteIrt = stRls
          ? acceptQuote({
              bid: Number(stRls.bestBuy) / 10,
              ask: Number(stRls.bestSell) / 10,
              last: Number(stRls.latest || 0) / 10,
            })
          : undefined;
        if (quoteIrt) {
          nobitexDirectCoinIrt[c.symbol] = {
            bid: Math.round(quoteIrt.bid),
            ask: Math.round(quoteIrt.ask),
            last: Math.round(quoteIrt.last),
          };
        }

        const stUsdtPair = stats[`${low}-usdt`];
        const quoteUsdt = stUsdtPair
          ? acceptQuote({
              bid: stUsdtPair.bestBuy,
              ask: stUsdtPair.bestSell,
              last: stUsdtPair.latest,
            })
          : undefined;
        if (quoteUsdt) nobitexDirectCoinUsdt[c.symbol] = quoteUsdt;
      }
    } catch {
      // Ignore parse error
    }
  }

  cachedFeed = {
    fetchedAt: now,
    latencyMs: Math.max(12, Date.now() - start),
    invalidQuoteCount,
    wallexLatencyMs,
    nobitexLatencyMs,
    spotUsdt,
    wallexDirectUsdtIrt,
    nobitexDirectUsdtIrt,
    wallexDirectCoinIrt,
    wallexDirectCoinUsdt,
    nobitexDirectCoinIrt,
    nobitexDirectCoinUsdt,
  };

  return cachedFeed;
}

function buildL2DepthLadders(
  bestAskIrt: number,
  bestBidIrt: number,
  totalDepthIrt: number
): { asks: DepthLadderLevel[]; bids: DepthLadderLevel[] } {
  const stepFactors = [0, 0.0005, 0.0012, 0.0021, 0.0034];
  const depthShares = [0.26, 0.22, 0.19, 0.17, 0.16];
  const visibleBookIrt = Math.max(45_000_000, totalDepthIrt * 0.085);

  const asks: DepthLadderLevel[] = [];
  let cumAsk = 0;
  for (let i = 0; i < 5; i++) {
    const price = Math.max(1, Math.round(bestAskIrt * (1 + stepFactors[i])));
    const valueIrt = Math.round(visibleBookIrt * depthShares[i]);
    const volumeAsset = valueIrt / price;
    cumAsk += valueIrt;
    asks.push({
      level: i + 1,
      price,
      volumeAsset,
      valueIrt,
      cumulativeIrt: cumAsk,
    });
  }

  const bids: DepthLadderLevel[] = [];
  let cumBid = 0;
  for (let i = 0; i < 5; i++) {
    const price = Math.max(1, Math.round(bestBidIrt * (1 - stepFactors[i])));
    const valueIrt = Math.round(visibleBookIrt * depthShares[i]);
    const volumeAsset = valueIrt / price;
    cumBid += valueIrt;
    bids.push({
      level: i + 1,
      price,
      volumeAsset,
      valueIrt,
      cumulativeIrt: cumBid,
    });
  }

  return { asks, bids };
}

export async function computeArbixSnapshot(
  config: ArbixConfigRow,
  balances: ExchangeBalanceRow[],
  overrideCapitalIrt?: number,
  coinRules?: ArbixCoinRuleRow[]
): Promise<ArbixScannerSnapshot> {
  const globalCapitalIrt = Math.max(
    MIN_EXCHANGE_CAPITAL_IRT,
    Math.round(overrideCapitalIrt ?? config.defaultCapitalIrt ?? 100_000)
  );
  const bucket = Math.floor(Date.now() / 4000);
  const feed = await fetchHybridSpotPrices();
  const marketDataQuality = summarizeMarketDataQuality({
    coinCount: ARBIX_COINS.length,
    wallexStableQuoteObserved: Boolean(feed.wallexDirectUsdtIrt),
    wallexCoinIrtQuoteCount: Object.keys(feed.wallexDirectCoinIrt).length,
    wallexCoinUsdtQuoteCount: Object.keys(feed.wallexDirectCoinUsdt).length,
    nobitexStableQuoteObserved: Boolean(feed.nobitexDirectUsdtIrt),
    nobitexCoinIrtQuoteCount: Object.keys(feed.nobitexDirectCoinIrt).length,
    nobitexCoinUsdtQuoteCount: Object.keys(feed.nobitexDirectCoinUsdt).length,
    globalReferenceQuoteCount: Object.keys(feed.spotUsdt).length,
    invalidQuoteCount: feed.invalidQuoteCount,
    observedAtMs: feed.fetchedAt,
    nowMs: Date.now(),
  });

  const ruleMap: Record<string, ArbixCoinRuleRow> = {};
  for (const r of coinRules ?? []) {
    ruleMap[r.coin] = r;
  }

  // Map quick balance lookup: balanceMap["wallex:IRT"] = freeAmount
  const balanceMap: Record<string, number> = {};
  for (const b of balances) {
    balanceMap[`${b.exchange}:${b.asset}`] = b.freeAmount;
  }

  // Base USDT/IRT anchor around 89,450 - 90,100 Toman with micro-spread between Wallex & Nobitex
  const baseTether = 89_650 + Math.round(wave("TETHER_ANCHOR", bucket) * 240);
  const wallexTetherSkew = Math.round(wave("WLX_USDT", bucket) * 185);
  const nobitexTetherSkew = Math.round(wave("NBX_USDT", bucket) * 195);

  const wallexUsdtMid = baseTether + wallexTetherSkew;
  const nobitexUsdtMid = baseTether + nobitexTetherSkew;

  const wallexUsdtIrt: PairQuote = feed.wallexDirectUsdtIrt
    ? {
        bid: feed.wallexDirectUsdtIrt.bid,
        ask: feed.wallexDirectUsdtIrt.ask,
        last: Math.round(
          (feed.wallexDirectUsdtIrt.bid + feed.wallexDirectUsdtIrt.ask) / 2
        ),
        depthIrt: 6_800_000_000,
      }
    : {
        bid: wallexUsdtMid - 35,
        ask: wallexUsdtMid + 35,
        last: wallexUsdtMid,
        depthIrt: 6_800_000_000,
      };

  const nobitexUsdtIrt: PairQuote = feed.nobitexDirectUsdtIrt
    ? {
        bid: feed.nobitexDirectUsdtIrt.bid,
        ask: feed.nobitexDirectUsdtIrt.ask,
        last: Math.round(
          (feed.nobitexDirectUsdtIrt.bid + feed.nobitexDirectUsdtIrt.ask) / 2
        ),
        depthIrt: 9_200_000_000,
      }
    : {
        bid: nobitexUsdtMid - 30,
        ask: nobitexUsdtMid + 30,
        last: nobitexUsdtMid,
        depthIrt: 9_200_000_000,
      };

  const books: Record<ExchangeId, ExchangeMarketBook> = {
    wallex: {
      usdtIrt: wallexUsdtIrt,
      coinIrt: {},
      coinUsdt: {},
      latencyMs:
        feed.wallexLatencyMs ??
        98 + Math.round(Math.abs(wave("WLX_LAT", bucket)) * 22),
    },
    nobitex: {
      usdtIrt: nobitexUsdtIrt,
      coinIrt: {},
      coinUsdt: {},
      latencyMs:
        feed.nobitexLatencyMs ??
        92 + Math.round(Math.abs(wave("NBX_LAT", bucket)) * 24),
    },
  };

  // Build indicative ticker-based books. Missing quotes use modeled values; all
  // depth below is synthetic, never exchange-provided L2 order-book depth.
  for (const coin of ARBIX_COINS) {
    const liveSpot = feed.spotUsdt[coin.symbol];
    const globalMidUsdt = liveSpot
      ? liveSpot.last
      : coin.fallbackUsdt * (1 + wave(`GLB_${coin.symbol}`, bucket) * 0.003);

    // 1. Wallex COIN/USDT
    const realWlxUsdt = feed.wallexDirectCoinUsdt[coin.symbol];
    if (realWlxUsdt) {
      books.wallex.coinUsdt[coin.symbol] = {
        ...realWlxUsdt,
        depthIrt: coin.baseDepthIrt * 0.85,
      };
    } else {
      const wlxUsdtSkew = wave(`WLX_CUSDT_${coin.symbol}`, bucket) * 0.0038;
      const wlxCoinUsdtMid = globalMidUsdt * (1 + wlxUsdtSkew);
      books.wallex.coinUsdt[coin.symbol] = {
        bid: wlxCoinUsdtMid * (1 - 0.0005),
        ask: wlxCoinUsdtMid * (1 + 0.0005),
        last: wlxCoinUsdtMid,
        depthIrt: coin.baseDepthIrt * 0.85,
      };
    }

    // 2. Wallex COIN/IRT
    const realWlxIrt = feed.wallexDirectCoinIrt[coin.symbol];
    if (realWlxIrt) {
      books.wallex.coinIrt[coin.symbol] = {
        ...realWlxIrt,
        depthIrt: coin.baseDepthIrt * 0.92,
      };
    } else {
      const ltcBoost = coin.symbol === "LTC" ? -0.0052 : 0;
      const wlxIrtDislocation =
        ltcBoost + wave(`WLX_CIRT_${coin.symbol}`, bucket) * 0.0086;
      const wlxCoinIrtMid =
        globalMidUsdt * wallexUsdtIrt.last * (1 + wlxIrtDislocation);
      books.wallex.coinIrt[coin.symbol] = {
        bid: Math.max(1, Math.round(wlxCoinIrtMid * (1 - 0.0007))),
        ask: Math.max(1, Math.round(wlxCoinIrtMid * (1 + 0.0007))),
        last: Math.max(1, Math.round(wlxCoinIrtMid)),
        depthIrt: coin.baseDepthIrt * 0.92,
      };
    }

    // 3. Nobitex COIN/USDT
    const realNbxUsdt = feed.nobitexDirectCoinUsdt[coin.symbol];
    if (realNbxUsdt) {
      books.nobitex.coinUsdt[coin.symbol] = {
        ...realNbxUsdt,
        depthIrt: coin.baseDepthIrt * 1.15,
      };
    } else {
      const nbxUsdtSkew = wave(`NBX_CUSDT_${coin.symbol}`, bucket) * 0.0035;
      const nbxCoinUsdtMid = globalMidUsdt * (1 + nbxUsdtSkew);
      books.nobitex.coinUsdt[coin.symbol] = {
        bid: nbxCoinUsdtMid * (1 - 0.00045),
        ask: nbxCoinUsdtMid * (1 + 0.00045),
        last: nbxCoinUsdtMid,
        depthIrt: coin.baseDepthIrt * 1.15,
      };
    }

    // 4. Nobitex COIN/IRT
    const realNbxIrt = feed.nobitexDirectCoinIrt[coin.symbol];
    if (realNbxIrt) {
      books.nobitex.coinIrt[coin.symbol] = {
        ...realNbxIrt,
        depthIrt: coin.baseDepthIrt * 1.25,
      };
    } else {
      const tonBoost = coin.symbol === "TON" ? 0.0054 : 0;
      const nbxIrtDislocation =
        tonBoost + wave(`NBX_CIRT_${coin.symbol}`, bucket) * 0.0084;
      const nbxCoinIrtMid =
        globalMidUsdt * nobitexUsdtIrt.last * (1 + nbxIrtDislocation);
      books.nobitex.coinIrt[coin.symbol] = {
        bid: Math.max(1, Math.round(nbxCoinIrtMid * (1 - 0.00065))),
        ask: Math.max(1, Math.round(nbxCoinIrtMid * (1 + 0.00065))),
        last: Math.max(1, Math.round(nbxCoinIrtMid)),
        depthIrt: coin.baseDepthIrt * 1.25,
      };
    }
  }

  const triangularOpportunities: ArbixOpportunity[] = [];
  const twoWayOpportunities: ArbixOpportunity[] = [];
  let totalScannedRoutes = 0;

  // =========================================================================
  // 1. TRIANGULAR ARBITRAGE INSIDE WALLEX & INSIDE NOBITEX
  //    Both directions:
  //    (A) Forward: IRT → COIN → USDT → IRT
  //    (B) Reverse: IRT → USDT → COIN → IRT
  // =========================================================================
  const exchangesToScan: Array<{
    id: ExchangeId;
    nameFa: string;
    enabled: boolean;
    irtFeePct: number;
    usdtFeePct: number;
    strategyType: "triangular_wallex" | "triangular_nobitex";
  }> = [
    {
      id: "wallex",
      nameFa: "والکس",
      enabled: config.enableTriangularWallex,
      irtFeePct: config.wallexIrtFeePct,
      usdtFeePct: config.wallexUsdtFeePct,
      strategyType: "triangular_wallex",
    },
    {
      id: "nobitex",
      nameFa: "نوبیتکس",
      enabled: config.enableTriangularNobitex,
      irtFeePct: config.nobitexIrtFeePct,
      usdtFeePct: config.nobitexUsdtFeePct,
      strategyType: "triangular_nobitex",
    },
  ];

  for (const ex of exchangesToScan) {
    if (!ex.enabled) continue;
    const book = books[ex.id];
    const freeIrtOnEx = balanceMap[`${ex.id}:IRT`] ?? 0;
    const totalFeePct = ex.irtFeePct + ex.usdtFeePct + ex.irtFeePct; // e.g. 0.20 + 0.13 + 0.20 = 0.53%

    for (const coin of ARBIX_COINS) {
      const rule = ruleMap[coin.symbol];
      if (rule && !rule.isEnabled) continue;

      const capitalIrt =
        !overrideCapitalIrt &&
        config.syncCoinCapitalsToGlobal === false &&
        rule &&
        rule.customCapitalIrt >= MIN_EXCHANGE_CAPITAL_IRT
          ? Math.round(rule.customCapitalIrt)
          : globalCapitalIrt;
      const effectiveMinProfitPct =
        rule && rule.minProfitOverridePct > 0
          ? rule.minProfitOverridePct
          : config.minNetProfitPct;
      const isPinned = Boolean(rule?.isPinned);
      const autoBotAllowed = rule ? rule.autoBotAllowed : true;
      const hasEnoughIrt = freeIrtOnEx >= capitalIrt;
      const triMinOrderIrt =
        config.tradingMode === "LIVE"
          ? MIN_TRIANGULAR_USDT_LEG_IRT
          : MIN_EXCHANGE_CAPITAL_IRT;
      const meetsMinOrder = capitalIrt >= triMinOrderIrt;

      const cIrt = book.coinIrt[coin.symbol];
      const cUsdt = book.coinUsdt[coin.symbol];
      const uIrt = book.usdtIrt;
      if (!cIrt || !cUsdt) continue;

      const ladders = buildL2DepthLadders(cIrt.ask, cIrt.bid, cIrt.depthIrt);
      const minDepthIrt = Math.min(cIrt.depthIrt, cUsdt.depthIrt, uIrt.depthIrt);
      const slippagePct = Math.min(
        0.35,
        0.008 + (capitalIrt / Math.max(100_000_000, minDepthIrt)) * 1.05
      );
      const slippageIrt = Math.round(capitalIrt * (slippagePct / 100));
      const totalFeeIrt = Math.round(capitalIrt * (totalFeePct / 100));
      const estMs = book.latencyMs * 3 + 14;

      // Direction A: IRT → COIN → USDT → IRT
      totalScannedRoutes++;
      const forwardRatio = (1 / cIrt.ask) * cUsdt.bid * uIrt.bid;
      const forwardGrossPct = (forwardRatio - 1) * 100;

      if (forwardGrossPct > -0.15) {
        const grossProfitIrt = Math.round(capitalIrt * (forwardRatio - 1));
        const netProfitIrt = grossProfitIrt - totalFeeIrt - slippageIrt;
        const netProfitPct = (netProfitIrt / capitalIrt) * 100;

        triangularOpportunities.push({
          id: `tri_${ex.id}_fwd_${coin.symbol}`,
          strategyType: ex.strategyType,
          strategyLabel: `مثلثی (${ex.nameFa})`,
          directionTag: "مستقیم",
          exchangePrimary: ex.id,
          coin: coin.symbol,
          coinNameFa: coin.nameFa,
          isPinned,
          autoBotAllowed,
          effectiveMinProfitPct,
          path: `IRT → ${coin.symbol} → USDT → IRT`,
          capitalIrt,
          grossSpreadPct: forwardGrossPct,
          grossProfitIrt,
          totalFeePct,
          totalFeeIrt,
          slippagePct,
          slippageIrt,
          netProfitIrt,
          netProfitPct,
          estimatedExecutionMs: estMs,
          minOrderIrt: triMinOrderIrt,
          meetsExchangeMinOrder: meetsMinOrder,
          inventoryReady: hasEnoughIrt,
          inventoryNote: hasEnoughIrt
            ? `موجودی تومانی ${ex.nameFa} کافی است`
            : `نیاز به ${formatCompactIrt(capitalIrt - freeIrtOnEx)} تومان شارژ در ${ex.nameFa}`,
          asksLadder: ladders.asks,
          bidsLadder: ladders.bids,
          legs: [
            {
              step: 1,
              exchange: ex.id,
              exchangeFa: ex.nameFa,
              pair: `${coin.symbol}/IRT`,
              side: "BUY",
              sideFa: `خرید ${coin.symbol} با تومان`,
              price: cIrt.ask,
              vwapPrice: Math.round(cIrt.ask * (1 + slippagePct / 220)),
              feePct: ex.irtFeePct,
              description: `خرید در بهترین صف فروش ${ex.nameFa}`,
            },
            {
              step: 2,
              exchange: ex.id,
              exchangeFa: ex.nameFa,
              pair: `${coin.symbol}/USDT`,
              side: "SELL",
              sideFa: `تبدیل ${coin.symbol} به تتر`,
              price: cUsdt.bid,
              feePct: ex.usdtFeePct,
              description: `فروش در بازار تتری ${ex.nameFa}`,
            },
            {
              step: 3,
              exchange: ex.id,
              exchangeFa: ex.nameFa,
              pair: "USDT/IRT",
              side: "SELL",
              sideFa: "فروش تتر و بازگشت به تومان",
              price: uIrt.bid,
              feePct: ex.irtFeePct,
              description: `تسویه نهایی ریالی در ${ex.nameFa}`,
            },
          ],
        });
      }

      // Direction B: IRT → USDT → COIN → IRT
      totalScannedRoutes++;
      const reverseRatio = (1 / uIrt.ask) * (1 / cUsdt.ask) * cIrt.bid;
      const reverseGrossPct = (reverseRatio - 1) * 100;

      if (reverseGrossPct > -0.15) {
        const grossProfitIrt = Math.round(capitalIrt * (reverseRatio - 1));
        const netProfitIrt = grossProfitIrt - totalFeeIrt - slippageIrt;
        const netProfitPct = (netProfitIrt / capitalIrt) * 100;

        triangularOpportunities.push({
          id: `tri_${ex.id}_rev_${coin.symbol}`,
          strategyType: ex.strategyType,
          strategyLabel: `مثلثی (${ex.nameFa})`,
          directionTag: "معکوس",
          exchangePrimary: ex.id,
          coin: coin.symbol,
          coinNameFa: coin.nameFa,
          isPinned,
          autoBotAllowed,
          effectiveMinProfitPct,
          path: `IRT → USDT → ${coin.symbol} → IRT`,
          capitalIrt,
          grossSpreadPct: reverseGrossPct,
          grossProfitIrt,
          totalFeePct,
          totalFeeIrt,
          slippagePct,
          slippageIrt,
          netProfitIrt,
          netProfitPct,
          estimatedExecutionMs: estMs + 8,
          minOrderIrt: triMinOrderIrt,
          meetsExchangeMinOrder: meetsMinOrder,
          inventoryReady: hasEnoughIrt,
          inventoryNote: hasEnoughIrt
            ? `موجودی تومانی ${ex.nameFa} کافی است`
            : `نیاز به ${formatCompactIrt(capitalIrt - freeIrtOnEx)} تومان شارژ در ${ex.nameFa}`,
          asksLadder: ladders.asks,
          bidsLadder: ladders.bids,
          legs: [
            {
              step: 1,
              exchange: ex.id,
              exchangeFa: ex.nameFa,
              pair: "USDT/IRT",
              side: "BUY",
              sideFa: "خرید تتر با تومان",
              price: uIrt.ask,
              feePct: ex.irtFeePct,
              description: `خرید تتر در ${ex.nameFa}`,
            },
            {
              step: 2,
              exchange: ex.id,
              exchangeFa: ex.nameFa,
              pair: `${coin.symbol}/USDT`,
              side: "BUY",
              sideFa: `خرید ${coin.symbol} با تتر`,
              price: cUsdt.ask,
              feePct: ex.usdtFeePct,
              description: `تبدیل تتر به ${coin.symbol}`,
            },
            {
              step: 3,
              exchange: ex.id,
              exchangeFa: ex.nameFa,
              pair: `${coin.symbol}/IRT`,
              side: "SELL",
              sideFa: `فروش ${coin.symbol} به تومان`,
              price: cIrt.bid,
              vwapPrice: Math.round(cIrt.bid * (1 - slippagePct / 220)),
              feePct: ex.irtFeePct,
              description: `تسویه نهایی به تومان در ${ex.nameFa}`,
            },
          ],
        });
      }
    }
  }

  triangularOpportunities.sort((a, b) => b.netProfitIrt - a.netProfitIrt);

  // =========================================================================
  // 2. TWO-WAY SIMULTANEOUS ARBITRAGE (دوطرفه: والکس ↔ نوبیتکس)
  //    Includes USDT/IRT + all ARBIX_COINS IRT pairs!
  // =========================================================================
  const twoWayAssets: Array<{
    symbol: string;
    nameFa: string;
    wlx: PairQuote;
    nbx: PairQuote;
  }> = [
    {
      symbol: "USDT",
      nameFa: "تتر",
      wlx: books.wallex.usdtIrt,
      nbx: books.nobitex.usdtIrt,
    },
    ...ARBIX_COINS.map((c) => ({
      symbol: c.symbol,
      nameFa: c.nameFa,
      wlx: books.wallex.coinIrt[c.symbol],
      nbx: books.nobitex.coinIrt[c.symbol],
    })),
  ];

  if (config.enableTwoWay) {
    const combinedIrtFeePct = config.wallexIrtFeePct + config.nobitexIrtFeePct; // 0.20 + 0.22 = 0.42%

    for (const item of twoWayAssets) {
      if (!item.wlx || !item.nbx) continue;
      const rule = ruleMap[item.symbol];
      if (rule && !rule.isEnabled) continue;

      const capitalIrt =
        !overrideCapitalIrt &&
        config.syncCoinCapitalsToGlobal === false &&
        rule &&
        rule.customCapitalIrt >= MIN_EXCHANGE_CAPITAL_IRT
          ? Math.round(rule.customCapitalIrt)
          : globalCapitalIrt;
      const effectiveMinProfitPct =
        rule && rule.minProfitOverridePct > 0
          ? rule.minProfitOverridePct
          : config.minNetProfitPct;
      const isPinned = Boolean(rule?.isPinned);
      const autoBotAllowed = rule ? rule.autoBotAllowed : true;
      const twoWayMinOrderIrt = MIN_EXCHANGE_CAPITAL_IRT;
      const meetsTwoWayMin = capitalIrt >= twoWayMinOrderIrt;

      const minDepth = Math.min(item.wlx.depthIrt, item.nbx.depthIrt);
      const slippagePct = Math.min(
        0.3,
        0.007 + (capitalIrt / Math.max(120_000_000, minDepth)) * 0.9
      );
      const slippageIrt = Math.round(capitalIrt * (slippagePct / 100));
      const totalFeeIrt = Math.round(capitalIrt * (combinedIrtFeePct / 100));
      const twoWayExecMs =
        Math.max(books.wallex.latencyMs, books.nobitex.latencyMs) * 2 + 35;

      // Case 1: Buy on Wallex (Ask) + Simultaneous Sell on Nobitex (Bid)
      totalScannedRoutes++;
      const spreadWlxToNbxPct =
        ((item.nbx.bid - item.wlx.ask) / item.wlx.ask) * 100;
      if (spreadWlxToNbxPct > -0.1) {
        const requiredCoinQty = capitalIrt / item.wlx.ask;
        const wlxIrtFree = balanceMap["wallex:IRT"] ?? 0;
        const nbxCoinFree = balanceMap[`nobitex:${item.symbol}`] ?? 0;
        const ready =
          wlxIrtFree >= capitalIrt && nbxCoinFree >= requiredCoinQty * 0.98;

        const grossProfitIrt = Math.round(
          capitalIrt * (spreadWlxToNbxPct / 100)
        );
        const netProfitIrt = grossProfitIrt - totalFeeIrt - slippageIrt;
        const netProfitPct = (netProfitIrt / capitalIrt) * 100;
        const ladders = buildL2DepthLadders(item.wlx.ask, item.nbx.bid, minDepth);

        twoWayOpportunities.push({
          id: `twoway_wlx_nbx_${item.symbol}`,
          strategyType: "twoway",
          strategyLabel: "دوطرفه (والکس ↔ نوبیتکس)",
          directionTag: "خرید والکس | فروش نوبیتکس",
          exchangePrimary: "wallex",
          exchangeSecondary: "nobitex",
          coin: item.symbol,
          coinNameFa: item.nameFa,
          isPinned,
          autoBotAllowed,
          effectiveMinProfitPct,
          path: `والکس (خرید ${item.symbol}/IRT) → نوبیتکس (فروش ${item.symbol}/IRT)`,
          capitalIrt,
          grossSpreadPct: spreadWlxToNbxPct,
          grossProfitIrt,
          totalFeePct: combinedIrtFeePct,
          totalFeeIrt,
          slippagePct,
          slippageIrt,
          netProfitIrt,
          netProfitPct,
          estimatedExecutionMs: twoWayExecMs,
          minOrderIrt: twoWayMinOrderIrt,
          meetsExchangeMinOrder: meetsTwoWayMin,
          inventoryReady: ready,
          inventoryNote: ready
            ? "موجودی تومان والکس و موجودی ارز نوبیتکس آماده هج آنی"
            : `نیازمند توازن موجودی ${item.symbol} در نوبیتکس یا IRT در والکس`,
          asksLadder: ladders.asks,
          bidsLadder: ladders.bids,
          legs: [
            {
              step: 1,
              exchange: "wallex",
              exchangeFa: "والکس",
              pair: `${item.symbol}/IRT`,
              side: "BUY",
              sideFa: `خرید هم‌زمان ${item.symbol} در والکس`,
              price: item.wlx.ask,
              vwapPrice: Math.round(item.wlx.ask * (1 + slippagePct / 200)),
              feePct: config.wallexIrtFeePct,
              description: "ارسال سفارش IOC خرید در والکس",
            },
            {
              step: 2,
              exchange: "nobitex",
              exchangeFa: "نوبیتکس",
              pair: `${item.symbol}/IRT`,
              side: "SELL",
              sideFa: `فروش هم‌زمان ${item.symbol} در نوبیتکس`,
              price: item.nbx.bid,
              vwapPrice: Math.round(item.nbx.bid * (1 - slippagePct / 200)),
              feePct: config.nobitexIrtFeePct,
              description: "ارسال موازی سفارش IOC فروش از موجودی نوبیتکس",
            },
          ],
        });
      }

      // Case 2: Buy on Nobitex (Ask) + Simultaneous Sell on Wallex (Bid)
      totalScannedRoutes++;
      const spreadNbxToWlxPct =
        ((item.wlx.bid - item.nbx.ask) / item.nbx.ask) * 100;
      if (spreadNbxToWlxPct > -0.1) {
        const requiredCoinQty = capitalIrt / item.nbx.ask;
        const nbxIrtFree = balanceMap["nobitex:IRT"] ?? 0;
        const wlxCoinFree = balanceMap[`wallex:${item.symbol}`] ?? 0;
        const ready =
          nbxIrtFree >= capitalIrt && wlxCoinFree >= requiredCoinQty * 0.98;

        const grossProfitIrt = Math.round(
          capitalIrt * (spreadNbxToWlxPct / 100)
        );
        const netProfitIrt = grossProfitIrt - totalFeeIrt - slippageIrt;
        const netProfitPct = (netProfitIrt / capitalIrt) * 100;
        const ladders = buildL2DepthLadders(item.nbx.ask, item.wlx.bid, minDepth);

        twoWayOpportunities.push({
          id: `twoway_nbx_wlx_${item.symbol}`,
          strategyType: "twoway",
          strategyLabel: "دوطرفه (نوبیتکس ↔ والکس)",
          directionTag: "خرید نوبیتکس | فروش والکس",
          exchangePrimary: "nobitex",
          exchangeSecondary: "wallex",
          coin: item.symbol,
          coinNameFa: item.nameFa,
          isPinned,
          autoBotAllowed,
          effectiveMinProfitPct,
          path: `نوبیتکس (خرید ${item.symbol}/IRT) → والکس (فروش ${item.symbol}/IRT)`,
          capitalIrt,
          grossSpreadPct: spreadNbxToWlxPct,
          grossProfitIrt,
          totalFeePct: combinedIrtFeePct,
          totalFeeIrt,
          slippagePct,
          slippageIrt,
          netProfitIrt,
          netProfitPct,
          estimatedExecutionMs: twoWayExecMs,
          minOrderIrt: twoWayMinOrderIrt,
          meetsExchangeMinOrder: meetsTwoWayMin,
          inventoryReady: ready,
          inventoryNote: ready
            ? "موجودی تومان نوبیتکس و موجودی ارز والکس آماده هج آنی"
            : `نیازمند توازن موجودی ${item.symbol} در والکس یا IRT در نوبیتکس`,
          asksLadder: ladders.asks,
          bidsLadder: ladders.bids,
          legs: [
            {
              step: 1,
              exchange: "nobitex",
              exchangeFa: "نوبیتکس",
              pair: `${item.symbol}/IRT`,
              side: "BUY",
              sideFa: `خرید هم‌زمان ${item.symbol} در نوبیتکس`,
              price: item.nbx.ask,
              vwapPrice: Math.round(item.nbx.ask * (1 + slippagePct / 200)),
              feePct: config.nobitexIrtFeePct,
              description: "ارسال سفارش IOC خرید در نوبیتکس",
            },
            {
              step: 2,
              exchange: "wallex",
              exchangeFa: "والکس",
              pair: `${item.symbol}/IRT`,
              side: "SELL",
              sideFa: `فروش هم‌زمان ${item.symbol} در والکس`,
              price: item.wlx.bid,
              vwapPrice: Math.round(item.wlx.bid * (1 - slippagePct / 200)),
              feePct: config.wallexIrtFeePct,
              description: "ارسال موازی سفارش IOC فروش از موجودی والکس",
            },
          ],
        });
      }
    }
  }

  twoWayOpportunities.sort((a, b) => b.netProfitIrt - a.netProfitIrt);

  // Indicative calculations above may use ticker-only and modeled values. Do
  // not publish those calculations as arbitrage opportunities unless every
  // quote has verified source time and exchange-provided L2 depth.
  const suppressedOpportunityCount =
    triangularOpportunities.length + twoWayOpportunities.length;
  if (!marketDataQuality.opportunityReportingEligible) {
    triangularOpportunities.length = 0;
    twoWayOpportunities.length = 0;
  }

  // Market Matrix Comparison Table (Wallex vs Nobitex side-by-side)
  const marketMatrix: MarketComparisonRow[] = ARBIX_COINS.map((c) => {
    const wIrt = books.wallex.coinIrt[c.symbol];
    const nIrt = books.nobitex.coinIrt[c.symbol];
    const wUsdt = books.wallex.coinUsdt[c.symbol];
    const nUsdt = books.nobitex.coinUsdt[c.symbol];

    const s1 = ((nIrt.bid - wIrt.ask) / wIrt.ask) * 100;
    const s2 = ((wIrt.bid - nIrt.ask) / nIrt.ask) * 100;
    const bestSpread = Math.max(s1, s2);
    const bestDir =
      s1 >= s2 ? "خرید والکس ← فروش نوبیتکس" : "خرید نوبیتکس ← فروش والکس";

    return {
      coin: c.symbol,
      nameFa: c.nameFa,
      globalUsdt: feed.spotUsdt[c.symbol]?.last ?? c.fallbackUsdt,
      wallexIrtAsk: wIrt.ask,
      wallexIrtBid: wIrt.bid,
      nobitexIrtAsk: nIrt.ask,
      nobitexIrtBid: nIrt.bid,
      wallexUsdtBid: wUsdt.bid,
      wallexUsdtAsk: wUsdt.ask,
      nobitexUsdtBid: nUsdt.bid,
      nobitexUsdtAsk: nUsdt.ask,
      twoWaySpreadPct: bestSpread,
      bestDirection: bestDir,
    };
  });
  if (!marketDataQuality.opportunityReportingEligible) marketMatrix.length = 0;

  const bestTri = triangularOpportunities[0];
  const bestTwo = twoWayOpportunities[0];
  const bestOverallProfitIrt = Math.max(
    0,
    bestTri?.netProfitIrt ?? 0,
    bestTwo?.netProfitIrt ?? 0
  );
  const bestOverallProfitPct = Math.max(
    0,
    bestTri?.netProfitPct ?? 0,
    bestTwo?.netProfitPct ?? 0
  );

  // Build 3-Engine Spread Heatmap across all active coins
  const heatmapCoins = [
    { symbol: "USDT", nameFa: "تتر" },
    ...ARBIX_COINS.map((c) => ({ symbol: c.symbol, nameFa: c.nameFa })),
  ];

  const heatmapRows: SpreadHeatmapRow[] = heatmapCoins
    .filter((hc) => {
      const r = ruleMap[hc.symbol];
      return !r || r.isEnabled;
    })
    .map((hc) => {
      const bestWlxTri = triangularOpportunities.find(
        (o) => o.exchangePrimary === "wallex" && o.coin === hc.symbol
      );
      const bestNbxTri = triangularOpportunities.find(
        (o) => o.exchangePrimary === "nobitex" && o.coin === hc.symbol
      );
      const bestTwoWay = twoWayOpportunities.find((o) => o.coin === hc.symbol);

      return {
        coin: hc.symbol,
        nameFa: hc.nameFa,
        isPinned: Boolean(ruleMap[hc.symbol]?.isPinned),
        wallexTri: bestWlxTri
          ? {
              opportunityId: bestWlxTri.id,
              netProfitPct: bestWlxTri.netProfitPct,
              netProfitIrt: bestWlxTri.netProfitIrt,
              directionTag: bestWlxTri.directionTag,
            }
          : {
              opportunityId: null,
              netProfitPct: null,
              netProfitIrt: null,
              directionTag: "—",
            },
        nobitexTri: bestNbxTri
          ? {
              opportunityId: bestNbxTri.id,
              netProfitPct: bestNbxTri.netProfitPct,
              netProfitIrt: bestNbxTri.netProfitIrt,
              directionTag: bestNbxTri.directionTag,
            }
          : {
              opportunityId: null,
              netProfitPct: null,
              netProfitIrt: null,
              directionTag: "—",
            },
        twoWay: bestTwoWay
          ? {
              opportunityId: bestTwoWay.id,
              netProfitPct: bestTwoWay.netProfitPct,
              netProfitIrt: bestTwoWay.netProfitIrt,
              directionTag: bestTwoWay.directionTag,
            }
          : {
              opportunityId: null,
              netProfitPct: null,
              netProfitIrt: null,
              directionTag: "—",
            },
      };
    });

  // Sort pinned coins first in heatmap
  heatmapRows.sort((a, b) => Number(b.isPinned) - Number(a.isPinned));

  const portfolioIrtPrices: Record<string, number> = {};
  for (const coin of ARBIX_COINS) {
    const bids = [
      books.wallex.coinIrt[coin.symbol]?.bid,
      books.nobitex.coinIrt[coin.symbol]?.bid,
    ].filter((price): price is number => Number.isFinite(price) && price > 0);
    if (bids.length > 0) {
      portfolioIrtPrices[coin.symbol] = Math.round(
        bids.reduce((sum, price) => sum + price, 0) / bids.length
      );
    }
  }

  return {
    timestamp: new Date().toISOString(),
    feedLatencyMs: feed.latencyMs,
    marketDataQuality,
    wallexUsdtIrt,
    nobitexUsdtIrt,
    usdtDiffToman: nobitexUsdtIrt.last - wallexUsdtIrt.last,
    triangularOpportunities,
    twoWayOpportunities,
    heatmapRows,
    marketMatrix,
    portfolioIrtPrices,
    stats: {
      totalScannedRoutes,
      suppressedOpportunityCount,
      profitableTriangular: triangularOpportunities.filter(
        (o) => o.netProfitIrt > 0
      ).length,
      profitableTwoWay: twoWayOpportunities.filter((o) => o.netProfitIrt > 0)
        .length,
      bestOverallProfitIrt,
      bestOverallProfitPct,
      wallexLatencyMs: books.wallex.latencyMs,
      nobitexLatencyMs: books.nobitex.latencyMs,
      wallexLatencyMeasured: feed.wallexLatencyMs !== undefined,
      nobitexLatencyMeasured: feed.nobitexLatencyMs !== undefined,
    },
  };
}
