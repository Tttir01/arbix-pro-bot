import { safeErrorCategory } from "@/lib/safe-error";
import { readBoundedBytes } from "@/lib/bounded-json";
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { arbixCoinRules, arbixConfig } from "@/db/schema";
import { eq } from "drizzle-orm";
import { ensureArbixSeeded } from "@/lib/seed";
import { dispatchTelegramMessage } from "@/lib/telegram";
import { MIN_EXCHANGE_CAPITAL_IRT } from "@/lib/format";
import { encryptSecret, isVaultKeyConfigured, maskChatId } from "@/lib/vault";
import { getConfigPatchLockReason } from "@/lib/live-safety";
import {
  getInvalidConfigNumericField,
  getInvalidConfigSecretField,
  getInvalidConfigUrlField,
  normalizeHttpsBaseUrl,
  isSafeConfigCooldown,
  isSafeConfigIrtAmount,
  isSafeConfigPercent,
} from "@/lib/config-validation";

export const dynamic = "force-dynamic";

const MAX_CONFIG_REQUEST_BYTES = 64 * 1024;

async function readBoundedConfigBody(request: Request): Promise<string | null> {
  const result = await readBoundedBytes(request, MAX_CONFIG_REQUEST_BYTES);
  if (!result.ok) return result.reason === "too_large" ? null : "";
  return new TextDecoder("utf-8", { fatal: true }).decode(result.bytes);
}

interface ConfigPatchDependencies {
  database: typeof db;
  ensureSeeded: typeof ensureArbixSeeded;
  dispatchTelegram: typeof dispatchTelegramMessage;
}

export async function configPatch(
  request: NextRequest,
  { database, ensureSeeded, dispatchTelegram }: ConfigPatchDependencies = {
    database: db,
    ensureSeeded: ensureArbixSeeded,
    dispatchTelegram: dispatchTelegramMessage,
  },
) {
  try {
    const contentLength = request.headers.get("content-length");
    if (
      contentLength &&
      /^\d+$/.test(contentLength) &&
      Number(contentLength) > MAX_CONFIG_REQUEST_BYTES
    ) {
      return NextResponse.json(
        { ok: false, code: "CONFIG_BODY_TOO_LARGE", error: "حجم درخواست تنظیمات بیش از حد مجاز است." },
        { status: 413, headers: { "Cache-Control": "no-store" } },
      );
    }

    let body: Record<string, unknown>;
    try {
      const rawBody = await readBoundedConfigBody(request);
      if (rawBody === null) {
        return NextResponse.json(
          { ok: false, code: "CONFIG_BODY_TOO_LARGE", error: "حجم درخواست تنظیمات بیش از حد مجاز است." },
          { status: 413, headers: { "Cache-Control": "no-store" } },
        );
      }
      body = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { ok: false, code: "INVALID_CONFIG_BODY", error: "درخواست JSON تنظیمات معتبر نیست." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_CONFIG_BODY", error: "بدنهٔ تنظیمات باید یک شیء JSON باشد." },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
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

    const invalidSecretField = getInvalidConfigSecretField(body);
    if (invalidSecretField) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_CONFIG_SECRET",
          error: `مقدار محرمانهٔ تنظیم ${invalidSecretField} از نوع یا طول مجاز خارج است.`,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const invalidNumericField = getInvalidConfigNumericField(body, MIN_EXCHANGE_CAPITAL_IRT);
    if (invalidNumericField) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_CONFIG_NUMBER",
          error: `مقدار عددی تنظیم ${invalidNumericField} معتبر نیست.`,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const invalidUrlField = getInvalidConfigUrlField(body);
    if (invalidUrlField) {
      return NextResponse.json(
        {
          ok: false,
          code: "INVALID_CONFIG_URL",
          error: `نشانی تنظیم ${invalidUrlField} باید یک URL پایهٔ HTTPS معتبر و بدون query یا اطلاعات ورود باشد.`,
        },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const hasSecretInput = ["wallexApiKey", "nobitexApiToken", "telegramBotToken", "telegramChatId"].some(
      (field) => typeof body[field] === "string" && (body[field] as string).trim().length > 0,
    );
    if (hasSecretInput && !isVaultKeyConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          code: "VAULT_KEY_NOT_CONFIGURED",
          error: "برای ذخیرهٔ امن اسرار، یک ARBIX_VAULT_SECRET تصادفی و منحصربه‌فرد با حداقل ۳۲ بایت در محیط سرور تنظیم کنید.",
        },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }

    await ensureSeeded();
    const [existing] = await database.select().from(arbixConfig).limit(1);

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

    if (isSafeConfigIrtAmount(body.defaultCapitalIrt, MIN_EXCHANGE_CAPITAL_IRT)) {
      patch.defaultCapitalIrt = Math.round(body.defaultCapitalIrt);
    }

    if (typeof body.syncCoinCapitalsToGlobal === "boolean") {
      patch.syncCoinCapitalsToGlobal = body.syncCoinCapitalsToGlobal;
    }
    if (typeof body.autoCompoundProfits === "boolean") {
      patch.autoCompoundProfits = body.autoCompoundProfits;
    }
    if (isSafeConfigPercent(body.spikeAlertThresholdPct, 0.1)) {
      patch.spikeAlertThresholdPct = body.spikeAlertThresholdPct;
    }

    if (body.resetAllCoinCapitals === true) {
      await database
        .update(arbixCoinRules)
        .set({ customCapitalIrt: 0, updatedAt: new Date() });
      patch.syncCoinCapitalsToGlobal = true;
    }

    if (isSafeConfigPercent(body.minNetProfitPct)) {
      patch.minNetProfitPct = body.minNetProfitPct;
    }
    if (isSafeConfigPercent(body.maxSlippagePct)) {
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
    if (isSafeConfigPercent(body.wallexIrtFeePct)) {
      patch.wallexIrtFeePct = body.wallexIrtFeePct;
    }
    if (isSafeConfigPercent(body.wallexUsdtFeePct)) {
      patch.wallexUsdtFeePct = body.wallexUsdtFeePct;
    }
    if (isSafeConfigPercent(body.nobitexIrtFeePct)) {
      patch.nobitexIrtFeePct = body.nobitexIrtFeePct;
    }
    if (isSafeConfigPercent(body.nobitexUsdtFeePct)) {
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
    if (isSafeConfigIrtAmount(body.dailyMaxLossIrt, 5_000)) {
      patch.dailyMaxLossIrt = Math.round(body.dailyMaxLossIrt);
    }
    if (isSafeConfigIrtAmount(body.maxOrderCapitalIrt, MIN_EXCHANGE_CAPITAL_IRT)) {
      patch.maxOrderCapitalIrt = Math.round(body.maxOrderCapitalIrt);
    }
    if (isSafeConfigCooldown(body.cooldownSeconds)) {
      patch.cooldownSeconds = Math.round(body.cooldownSeconds);
    }
    const wallexBaseUrl = normalizeHttpsBaseUrl(body.wallexBaseUrl);
    if (wallexBaseUrl) patch.wallexBaseUrl = wallexBaseUrl;
    const nobitexBaseUrl = normalizeHttpsBaseUrl(body.nobitexBaseUrl);
    if (nobitexBaseUrl) patch.nobitexBaseUrl = nobitexBaseUrl;
    const telegramApiBaseUrl = normalizeHttpsBaseUrl(body.telegramApiBaseUrl);
    if (telegramApiBaseUrl) patch.telegramApiBaseUrl = telegramApiBaseUrl;

    await database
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

      await dispatchTelegram({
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
    console.error("PATCH /api/config error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در ذخیره تنظیمات Arbix Pro" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  return configPatch(request);
}
