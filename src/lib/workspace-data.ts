import { db } from "@/db";
import {
  arbixConfig,
  exchangeBalances,
  arbixExecutions,
  telegramMessages,
  rebalanceTransfers,
  arbixCoinRules,
  ArbixExecutionRow,
  ExchangeBalanceRow,
  TelegramMessageRow,
  RebalanceTransferRow,
  ArbixCoinRuleRow,
} from "@/db/schema";
import { asc, desc } from "drizzle-orm";
import { ensureArbixSeeded } from "./seed";
import {
  computeArbixSnapshot,
  ArbixScannerSnapshot,
} from "./arbitrage-engine";
import {
  maskChatId,
  maskSecretToken,
  resolveEffectiveCredentials,
} from "./vault";

export interface SafeArbixConfig {
  id: number;
  tradingMode: "PAPER" | "LIVE";
  defaultCapitalIrt: number;
  minNetProfitPct: number;
  maxSlippagePct: number;
  autoExecuteEnabled: boolean;
  enableTriangularWallex: boolean;
  enableTriangularNobitex: boolean;
  enableTwoWay: boolean;
  wallexIrtFeePct: number;
  wallexUsdtFeePct: number;
  nobitexIrtFeePct: number;
  nobitexUsdtFeePct: number;
  hasWallexApiKey: boolean;
  hasNobitexApiToken: boolean;
  wallexApiKeyMasked: string;
  nobitexApiTokenMasked: string;
  hasTelegramBotToken: boolean;
  hasTelegramChatId: boolean;
  hasTelegramCredentials: boolean;
  telegramChatIdMasked: string;
  telegramBotTokenMasked: string;
  telegramAutoSend: boolean;
  telegramVaultLocked: boolean;
  syncCoinCapitalsToGlobal: boolean;
  autoCompoundProfits: boolean;
  spikeAlertThresholdPct: number;
  killSwitchActive: boolean;
  dailyMaxLossIrt: number;
  maxOrderCapitalIrt: number;
  cooldownSeconds: number;
  iranBridgeOnline: boolean;
  lastBridgeHeartbeatIso: string | null;
  wallexBaseUrl: string;
  nobitexBaseUrl: string;
  telegramApiBaseUrl: string;
}

export interface StrategyPerformanceItem {
  strategyType: "triangular_wallex" | "triangular_nobitex" | "twoway";
  label: string;
  count: number;
  netProfitIrt: number;
  avgMs: number;
}

export interface ArbixSummaryStats {
  totalExecutions: number;
  filledExecutions: number;
  winRatePct: number;
  cumulativeNetProfitIrt: number;
  liveVerifiedProfitIrt: number;
  liveVerifiedCount: number;
  paperProfitIrt: number;
  paperCount: number;
  todayNetProfitIrt: number;
  cumulativeFeesIrt: number;
  cumulativeSlippageIrt: number;
  avgExecutionMs: number;
  wallexTotalValueIrt: number;
  nobitexTotalValueIrt: number;
  strategyBreakdown: StrategyPerformanceItem[];
}

export interface InventorySkewRecommendation {
  asset: string;
  nameFa: string;
  wallexAmount: number;
  nobitexAmount: number;
  wallexSharePct: number;
  nobitexSharePct: number;
  fromExchange: "wallex" | "nobitex";
  fromExchangeFa: string;
  toExchange: "wallex" | "nobitex";
  toExchangeFa: string;
  recommendedAmount: number;
  network: string;
  networkFeeAsset: number;
  networkFeeIrt: number;
  estimatedMinutes: number;
  severity: "balanced" | "moderate" | "skewed";
}

export interface ArbixWorkspacePayload {
  config: SafeArbixConfig;
  snapshot: ArbixScannerSnapshot;
  balances: ExchangeBalanceRow[];
  coinRules: ArbixCoinRuleRow[];
  transfers: RebalanceTransferRow[];
  skewRecommendations: InventorySkewRecommendation[];
  executions: ArbixExecutionRow[];
  telegramFeed: TelegramMessageRow[];
  summary: ArbixSummaryStats;
}

export async function loadArbixWorkspace(
  overrideCapitalIrt?: number
): Promise<ArbixWorkspacePayload> {
  await ensureArbixSeeded();

  const [configs, balances, executions, telegramFeed, coinRules, transfers] =
    await Promise.all([
      db.select().from(arbixConfig).limit(1),
      db.select().from(exchangeBalances).orderBy(asc(exchangeBalances.id)),
      db
        .select()
        .from(arbixExecutions)
        .orderBy(desc(arbixExecutions.executedAt))
        .limit(80),
      db
        .select()
        .from(telegramMessages)
        .orderBy(desc(telegramMessages.createdAt))
        .limit(35),
      db.select().from(arbixCoinRules).orderBy(asc(arbixCoinRules.id)),
      db
        .select()
        .from(rebalanceTransfers)
        .orderBy(desc(rebalanceTransfers.createdAt))
        .limit(30),
    ]);

  const rawCfg = configs[0];
  const snapshot = await computeArbixSnapshot(
    rawCfg,
    balances,
    overrideCapitalIrt,
    coinRules
  );

  // Compute IRT valuation of Wallex & Nobitex portfolios
  const coinIrtPriceMap: Record<string, number> = {
    IRT: 1,
    USDT: snapshot.wallexUsdtIrt.last,
  };
  // Portfolio valuation uses indicative exchange ticker prices even when
  // the stricter arbitrage-reporting quality gate suppresses marketMatrix.
  for (const [coin, price] of Object.entries(snapshot.portfolioIrtPrices)) {
    if (Number.isFinite(price) && price > 0) coinIrtPriceMap[coin] = price;
  }

  let wallexTotalValueIrt = 0;
  let nobitexTotalValueIrt = 0;
  for (const b of balances) {
    const unitIrt = coinIrtPriceMap[b.asset] ?? 0;
    const val = (b.freeAmount + b.lockedAmount) * unitIrt;
    if (b.exchange === "wallex") wallexTotalValueIrt += val;
    if (b.exchange === "nobitex") nobitexTotalValueIrt += val;
  }

  // Compute Smart Inventory Skew & Rebalance Recommendations
  const ruleLookup: Record<string, ArbixCoinRuleRow> = {};
  for (const r of coinRules) ruleLookup[r.coin] = r;

  const trackedAssets = ["IRT", "USDT", "LTC", "TON", "TRX", "XRP", "SOL", "ETH", "BTC", "DOGE"];
  const skewRecommendations: InventorySkewRecommendation[] = trackedAssets.map(
    (asset) => {
      const wAmt =
        balances.find((b) => b.exchange === "wallex" && b.asset === asset)
          ?.freeAmount ?? 0;
      const nAmt =
        balances.find((b) => b.exchange === "nobitex" && b.asset === asset)
          ?.freeAmount ?? 0;
      const sum = wAmt + nAmt;
      const wallexSharePct = sum > 0 ? (wAmt / sum) * 100 : 50;
      const nobitexSharePct = sum > 0 ? (nAmt / sum) * 100 : 50;

      const fromExchange: "wallex" | "nobitex" =
        wAmt >= nAmt ? "wallex" : "nobitex";
      const toExchange: "wallex" | "nobitex" =
        fromExchange === "wallex" ? "nobitex" : "wallex";

      const rawDelta = Math.abs(wAmt - nAmt) / 2;
      const recommendedAmount =
        asset === "IRT"
          ? Math.round(rawDelta)
          : Number(rawDelta.toFixed(asset === "BTC" || asset === "ETH" ? 5 : 3));

      const rule = ruleLookup[asset];
      const network =
        asset === "IRT"
          ? "پایا / پل بانکی (SHABA)"
          : rule?.preferredNetwork ?? "TRC20";
      const networkFeeAsset = asset === "IRT" ? 0 : rule?.networkFeeAsset ?? 1;
      const unitIrt = coinIrtPriceMap[asset] ?? 1;
      const networkFeeIrt =
        asset === "IRT"
          ? 5_000
          : Math.round(networkFeeAsset * unitIrt);
      const estimatedMinutes =
        asset === "IRT" ? 45 : rule?.transferMinutes ?? 2;

      const maxShare = Math.max(wallexSharePct, nobitexSharePct);
      const severity: "balanced" | "moderate" | "skewed" =
        maxShare >= 64 ? "skewed" : maxShare >= 55 ? "moderate" : "balanced";

      return {
        asset,
        nameFa: asset === "IRT" ? "تومان" : rule?.nameFa ?? asset,
        wallexAmount: wAmt,
        nobitexAmount: nAmt,
        wallexSharePct,
        nobitexSharePct,
        fromExchange,
        fromExchangeFa: fromExchange === "wallex" ? "والکس" : "نوبیتکس",
        toExchange,
        toExchangeFa: toExchange === "wallex" ? "والکس" : "نوبیتکس",
        recommendedAmount,
        network,
        networkFeeAsset,
        networkFeeIrt,
        estimatedMinutes,
        severity,
      };
    }
  );

  const totalExecutions = executions.length;
  // Historical LIVE/FILLED rows are not exchange-verified without an explicit
  // reconciliation marker. No current route can create LIVE_VERIFIED records.
  const liveRows = executions.filter(
    (e) => e.mode === "LIVE" && e.status === "LIVE_VERIFIED"
  );
  const paperRows = executions.filter(
    (e) =>
      e.mode !== "LIVE" &&
      (e.status === "FILLED" || e.status === "SIMULATED")
  );
  const performanceRows = [...liveRows, ...paperRows];
  const filledExecutions = performanceRows.length;
  const wins = performanceRows.filter((e) => e.netProfitIrt > 0).length;
  const winRatePct =
    filledExecutions > 0 ? (wins / filledExecutions) * 100 : 100;

  const cumulativeNetProfitIrt = performanceRows.reduce(
    (acc, e) => acc + e.netProfitIrt,
    0
  );
  const liveVerifiedProfitIrt = liveRows.reduce(
    (acc, e) => acc + e.netProfitIrt,
    0
  );
  const liveVerifiedCount = liveRows.length;
  const paperProfitIrt = paperRows.reduce((acc, e) => acc + e.netProfitIrt, 0);
  const paperCount = paperRows.length;

  const dayCutoff = Date.now() - 24 * 3600 * 1000;
  const todayNetProfitIrt = performanceRows
    .filter((e) => new Date(e.executedAt).getTime() >= dayCutoff)
    .reduce((acc, e) => acc + e.netProfitIrt, 0);

  const cumulativeFeesIrt = performanceRows.reduce(
    (acc, e) => acc + e.totalFeeIrt,
    0
  );
  const cumulativeSlippageIrt = performanceRows.reduce(
    (acc, e) => acc + e.slippageIrt,
    0
  );
  const avgExecutionMs =
    performanceRows.length > 0
      ? Math.round(
          performanceRows.reduce((acc, e) => acc + e.executionMs, 0) /
            performanceRows.length
        )
      : 295;

  const strategyDefs: Array<{
    strategyType: "triangular_wallex" | "triangular_nobitex" | "twoway";
    label: string;
  }> = [
    { strategyType: "triangular_wallex", label: "مثلثی (والکس)" },
    { strategyType: "triangular_nobitex", label: "مثلثی (نوبیتکس)" },
    { strategyType: "twoway", label: "دوطرفه (والکس ↔ نوبیتکس)" },
  ];

  const strategyBreakdown: StrategyPerformanceItem[] = strategyDefs.map((d) => {
    const matching = performanceRows.filter(
      (e) => e.strategyType === d.strategyType
    );
    const count = matching.length;
    const netProfitIrt = matching.reduce((s, e) => s + e.netProfitIrt, 0);
    const avgMs =
      count > 0
        ? Math.round(matching.reduce((s, e) => s + e.executionMs, 0) / count)
        : 0;
    return {
      strategyType: d.strategyType,
      label: d.label,
      count,
      netProfitIrt,
      avgMs,
    };
  });

  const resolvedCreds = resolveEffectiveCredentials(rawCfg);

  const safeConfig: SafeArbixConfig = {
    id: rawCfg.id,
    tradingMode: rawCfg.tradingMode === "LIVE" ? "LIVE" : "PAPER",
    defaultCapitalIrt: rawCfg.defaultCapitalIrt,
    minNetProfitPct: rawCfg.minNetProfitPct,
    maxSlippagePct: rawCfg.maxSlippagePct,
    autoExecuteEnabled: rawCfg.autoExecuteEnabled,
    enableTriangularWallex: rawCfg.enableTriangularWallex,
    enableTriangularNobitex: rawCfg.enableTriangularNobitex,
    enableTwoWay: rawCfg.enableTwoWay,
    wallexIrtFeePct: rawCfg.wallexIrtFeePct,
    wallexUsdtFeePct: rawCfg.wallexUsdtFeePct,
    nobitexIrtFeePct: rawCfg.nobitexIrtFeePct,
    nobitexUsdtFeePct: rawCfg.nobitexUsdtFeePct,
    hasWallexApiKey: Boolean(resolvedCreds.wallexApiKey),
    hasNobitexApiToken: Boolean(
      resolvedCreds.nobitexApiToken ||
      (resolvedCreds.nobitexApiKey && resolvedCreds.nobitexApiPrivateKey)
    ),
    wallexApiKeyMasked: maskSecretToken(resolvedCreds.wallexApiKey),
    nobitexApiTokenMasked: maskSecretToken(
      resolvedCreds.nobitexApiToken || resolvedCreds.nobitexApiKey
    ),
    hasTelegramBotToken: Boolean(resolvedCreds.telegramBotToken),
    hasTelegramChatId: Boolean(resolvedCreds.telegramChatId),
    hasTelegramCredentials: Boolean(
      resolvedCreds.telegramBotToken && resolvedCreds.telegramChatId
    ),
    telegramChatIdMasked: maskChatId(resolvedCreds.telegramChatId),
    telegramBotTokenMasked: maskSecretToken(resolvedCreds.telegramBotToken),
    telegramAutoSend: rawCfg.telegramAutoSend,
    telegramVaultLocked: rawCfg.telegramVaultLocked,
    syncCoinCapitalsToGlobal: rawCfg.syncCoinCapitalsToGlobal,
    autoCompoundProfits: rawCfg.autoCompoundProfits,
    spikeAlertThresholdPct: rawCfg.spikeAlertThresholdPct,
    killSwitchActive: rawCfg.killSwitchActive,
    dailyMaxLossIrt: rawCfg.dailyMaxLossIrt,
    maxOrderCapitalIrt: rawCfg.maxOrderCapitalIrt,
    cooldownSeconds: rawCfg.cooldownSeconds,
    iranBridgeOnline: Boolean(
      rawCfg.lastBridgeHeartbeatAt &&
        Date.now() - new Date(rawCfg.lastBridgeHeartbeatAt).getTime() <= 15_000
    ),
    lastBridgeHeartbeatIso: rawCfg.lastBridgeHeartbeatAt
      ? new Date(rawCfg.lastBridgeHeartbeatAt).toISOString()
      : null,
    wallexBaseUrl: rawCfg.wallexBaseUrl || "https://api.wallex.ir",
    nobitexBaseUrl: rawCfg.nobitexBaseUrl || "https://apiv2.nobitex.ir",
    telegramApiBaseUrl:
      rawCfg.telegramApiBaseUrl || "https://api.telegram.org",
  };

  return {
    config: safeConfig,
    snapshot,
    balances,
    coinRules,
    transfers,
    skewRecommendations,
    executions,
    telegramFeed,
    summary: {
      totalExecutions,
      filledExecutions,
      winRatePct,
      cumulativeNetProfitIrt,
      liveVerifiedProfitIrt,
      liveVerifiedCount,
      paperProfitIrt,
      paperCount,
      todayNetProfitIrt,
      cumulativeFeesIrt,
      cumulativeSlippageIrt,
      avgExecutionMs,
      wallexTotalValueIrt,
      nobitexTotalValueIrt,
      strategyBreakdown,
    },
  };
}
