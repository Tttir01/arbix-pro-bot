import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixCoinRules, arbixConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { dispatchTelegramMessage } from "@/lib/telegram";
import { MIN_EXCHANGE_CAPITAL_IRT } from "@/lib/format";
import { encryptSecret, maskChatId } from "@/lib/vault";
import { getConfigPatchLockReason } from "@/lib/live-safety";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const lockReason = getConfigPatchLockReason(body);
    if (lockReason) {
      return NextResponse.json(
        {
          ok: false,
          code: lockReason,
          error:
            lockReason === "LIVE_EXECUTION_LOCKED"
              ? "حالت LIVE تا تکمیل و تأیید مستقل همهٔ گیت‌های ایمنی قابل فعال‌سازی نیست."
              : "ورود کلید صرافی تا تکمیل گیت‌های ایمنی LIVE غیرفعال است.",
        },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    await ensureArbixSeeded();
    const [existing] = await db.select().from(arbixConfig).limit(1);

    if (!existing) {
      return NextResponse.json(
        { ok: false, error: "پیکربندی یافت نشد" },
        { status: 404 }
      );
    }

    const patch: Partial<typeof arbixConfig.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (body.tradingMode === "PAPER") {
      patch.tradingMode = "PAPER";
    }

    if (
      typeof body.defaultCapitalIrt === "number" &&
      Number.isFinite(body.defaultCapitalIrt) &&
      body.defaultCapitalIrt >= MIN_EXCHANGE_CAPITAL_IRT
    ) {
      patch.defaultCapitalIrt = Math.round(body.defaultCapitalIrt);
    }

    if (typeof body.syncCoinCapitalsToGlobal === "boolean") {
      patch.syncCoinCapitalsToGlobal = body.syncCoinCapitalsToGlobal;
    }
    if (typeof body.autoCompoundProfits === "boolean") {
      patch.autoCompoundProfits = body.autoCompoundProfits;
    }
    if (
      typeof body.spikeAlertThresholdPct === "number" &&
      body.spikeAlertThresholdPct >= 0.1
    ) {
      patch.spikeAlertThresholdPct = body.spikeAlertThresholdPct;
    }

    if (body.resetAllCoinCapitals === true) {
      await db
        .update(arbixCoinRules)
        .set({ customCapitalIrt: 0, updatedAt: new Date() });
      patch.syncCoinCapitalsToGlobal = true;
    }

    if (typeof body.minNetProfitPct === "number") {
      patch.minNetProfitPct = body.minNetProfitPct;
    }
    if (typeof body.maxSlippagePct === "number") {
      patch.maxSlippagePct = body.maxSlippagePct;
    }
    if (typeof body.autoExecuteEnabled === "boolean") {
      patch.autoExecuteEnabled = body.autoExecuteEnabled;
    }
    if (typeof body.enableTriangularWallex === "boolean") {
      patch.enableTriangularWallex = body.enableTriangularWallex;
    }
    if (typeof body.enableTriangularNobitex === "boolean") {
      patch.enableTriangularNobitex = body.enableTriangularNobitex;
    }
    if (typeof body.enableTwoWay === "boolean") {
      patch.enableTwoWay = body.enableTwoWay;
    }
    if (typeof body.wallexIrtFeePct === "number" && body.wallexIrtFeePct >= 0) {
      patch.wallexIrtFeePct = body.wallexIrtFeePct;
    }
    if (typeof body.wallexUsdtFeePct === "number" && body.wallexUsdtFeePct >= 0) {
      patch.wallexUsdtFeePct = body.wallexUsdtFeePct;
    }
    if (typeof body.nobitexIrtFeePct === "number" && body.nobitexIrtFeePct >= 0) {
      patch.nobitexIrtFeePct = body.nobitexIrtFeePct;
    }
    if (typeof body.nobitexUsdtFeePct === "number" && body.nobitexUsdtFeePct >= 0) {
      patch.nobitexUsdtFeePct = body.nobitexUsdtFeePct;
    }

    // Encrypt Exchange API Keys (never wipe existing stored secret with empty string)
    if (typeof body.wallexApiKey === "string" && body.wallexApiKey.trim()) {
      patch.wallexApiKey = encryptSecret(body.wallexApiKey.trim());
    }
    if (typeof body.nobitexApiToken === "string" && body.nobitexApiToken.trim()) {
      patch.nobitexApiToken = encryptSecret(body.nobitexApiToken.trim());
    }

    // Handle Telegram Vault Lock & Encrypted Chat ID / Bot Token
    const vaultCanEdit =
      !existing.telegramVaultLocked ||
      body.unlockVault === true ||
      body.telegramVaultLocked === false;

    const wantsToUpdateTelegramCreds =
      (typeof body.telegramBotToken === "string" &&
        body.telegramBotToken.trim().length > 0) ||
      (typeof body.telegramChatId === "string" &&
        body.telegramChatId.trim().length > 0);

    if (wantsToUpdateTelegramCreds && !vaultCanEdit) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "گاوصندوق تلگرام قفل است (🔒). برای تغییر Chat ID یا توکن ربات، ابتدا قفل گاوصندوق را باز کنید.",
        },
        { status: 403 }
      );
    }

    if (
      vaultCanEdit &&
      typeof body.telegramBotToken === "string" &&
      body.telegramBotToken.trim()
    ) {
      patch.telegramBotToken = encryptSecret(body.telegramBotToken.trim());
    }

    let newlySavedChatIdMasked: string | undefined;
    if (
      vaultCanEdit &&
      typeof body.telegramChatId === "string" &&
      body.telegramChatId.trim()
    ) {
      const cleanChat = body.telegramChatId.trim();
      patch.telegramChatId = encryptSecret(cleanChat);
      newlySavedChatIdMasked = maskChatId(cleanChat);
    }

    if (typeof body.telegramVaultLocked === "boolean") {
      patch.telegramVaultLocked = body.telegramVaultLocked;
    } else if (body.lockAfterSave === true) {
      patch.telegramVaultLocked = true;
    }

    if (typeof body.telegramAutoSend === "boolean") {
      patch.telegramAutoSend = body.telegramAutoSend;
    }
    if (typeof body.killSwitchActive === "boolean") {
      patch.killSwitchActive = body.killSwitchActive;
      if (body.killSwitchActive) {
        patch.autoExecuteEnabled = false;
      }
    }
    if (typeof body.dailyMaxLossIrt === "number" && body.dailyMaxLossIrt >= 5_000) {
      patch.dailyMaxLossIrt = Math.round(body.dailyMaxLossIrt);
    }
    if (
      typeof body.maxOrderCapitalIrt === "number" &&
      body.maxOrderCapitalIrt >= MIN_EXCHANGE_CAPITAL_IRT
    ) {
      patch.maxOrderCapitalIrt = Math.round(body.maxOrderCapitalIrt);
    }
    if (typeof body.cooldownSeconds === "number" && body.cooldownSeconds >= 2) {
      patch.cooldownSeconds = Math.round(body.cooldownSeconds);
    }
    if (typeof body.wallexBaseUrl === "string" && body.wallexBaseUrl.startsWith("http")) {
      patch.wallexBaseUrl = body.wallexBaseUrl.trim();
    }
    if (typeof body.nobitexBaseUrl === "string" && body.nobitexBaseUrl.startsWith("http")) {
      patch.nobitexBaseUrl = body.nobitexBaseUrl.trim();
    }
    if (
      typeof body.telegramApiBaseUrl === "string" &&
      body.telegramApiBaseUrl.startsWith("http")
    ) {
      patch.telegramApiBaseUrl = body.telegramApiBaseUrl.trim().replace(/\/+$/, "");
    }

    await db
      .update(arbixConfig)
      .set(patch)
      .where(eq(arbixConfig.id, existing.id));

    // Notify Telegram if Kill-Switch changed
    if (
      typeof body.killSwitchActive === "boolean" &&
      body.killSwitchActive !== existing.killSwitchActive
    ) {
      const alertText = body.killSwitchActive
        ? [
            `🚨 هشدار امنیتی — Arbix Pro`,
            `وضعیت: 🔴 کلید توقف اضطراری (Kill-Switch) فعال شد!`,
            `ربات اجرای خودکار متوقف و ارسال سفارشات جدید قفل گردید.`,
          ].join("\n")
        : [
            `🟢 رفع قفل امنیتی — Arbix Pro`,
            `سپر توقف اضطراری غیرفعال شد و سامانه آماده ثبت سفارش است.`,
          ].join("\n");

      await dispatchTelegramMessage({
        text: alertText,
        botToken: patch.telegramBotToken ?? existing.telegramBotToken,
        chatId: patch.telegramChatId ?? existing.telegramChatId,
      });
    }

    return NextResponse.json({
      ok: true,
      telegramChatIdMasked: newlySavedChatIdMasked,
    });
  } catch (error) {
    console.error("PATCH /api/config error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در ذخیره تنظیمات Arbix Pro" },
      { status: 500 }
    );
  }
}
