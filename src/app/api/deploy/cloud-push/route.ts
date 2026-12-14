import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import { cancelResponseBody, readBoundedJson } from "@/lib/bounded-json";
import { redactSensitiveText, safeErrorCategory } from "@/lib/safe-error";
import { authenticatedGitHubPushOptions } from "@/lib/non-destructive-git-push";
import { createPrivateDeployWorkspace } from "@/lib/private-deploy-workspace";
import {
  repositoryVisibilityMatchesRequested,
  shouldCreatePrivateGitHubRepository,
} from "@/lib/github-repo-visibility";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

/**
 * Automates pushing the clean Arbix Pro codebase to the user's GitHub account
 * and generates 1-Click Deploy URLs for Render.com & Koyeb.com (plus optional direct Koyeb API deploy).
 */
export async function POST(request: NextRequest) {
  let workDir: string | undefined;
  const sensitiveValues: string[] = [];

  try {
    const parsedBody = await readBoundedJson(request, 64 * 1024);
    if (!parsedBody.ok) {
      const tooLarge = parsedBody.reason === "too_large";
      return NextResponse.json(
        { ok: false, code: tooLarge ? "DEPLOY_BODY_TOO_LARGE" : "INVALID_DEPLOY_BODY" },
        { status: tooLarge ? 413 : 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    if (!parsedBody.value || typeof parsedBody.value !== "object" || Array.isArray(parsedBody.value)) {
      return NextResponse.json(
        { ok: false, code: "INVALID_DEPLOY_BODY" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    const body = parsedBody.value as Record<string, unknown>;
    const githubToken = String(body.githubToken || "").trim();
    const repoName =
      String(body.repoName || "arbix-pro-bot")
        .trim()
        .replace(/[^a-zA-Z0-9-_]/g, "-") || "arbix-pro-bot";
    const isPrivate = shouldCreatePrivateGitHubRepository(body.isPrivate);
    const koyebApiToken = String(body.koyebApiToken || "").trim();
    const customDatabaseUrl = String(body.databaseUrl || "").trim();
    sensitiveValues.push(
      githubToken,
      encodeURIComponent(githubToken),
      koyebApiToken,
      customDatabaseUrl,
    );

    if (
      githubToken.length > 512 || koyebApiToken.length > 512 ||
      customDatabaseUrl.length > 2_048 || repoName.length > 100
    ) {
      return NextResponse.json(
        { ok: false, code: "INVALID_DEPLOY_FIELD_LENGTH" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (!githubToken) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "لطفاً توکن دسترسی گیت‌هاب (GitHub Personal Access Token) خود را وارد کنید تا سورس پروژه به‌طور خودکار به اکانت شما منتقل شود.",
        },
        { status: 400 }
      );
    }

    // 1. Verify GitHub User
    const ghUserRes = await fetch("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${githubToken}`,
        Accept: "application/vnd.github+json",
        "User-Agent": "Arbix-Pro-Deployer",
      },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });

    if (!ghUserRes.ok) {
      cancelResponseBody(ghUserRes);
      return NextResponse.json(
        {
          ok: false,
          error:
            "توکن گیت‌هاب معتبر نیست یا دسترسی repo ندارد. از تنظیمات GitHub یک Classic Token با تیک repo بسازید.",
        },
        { status: 401 }
      );
    }

    const ghUserParsed = await readBoundedJson(ghUserRes, 64 * 1024);
    if (!ghUserParsed.ok || !ghUserParsed.value || typeof ghUserParsed.value !== "object" || Array.isArray(ghUserParsed.value)) {
      return NextResponse.json({ ok: false, error: "پاسخ GitHub نامعتبر یا بیش‌ازحد بزرگ است." }, { status: 502 });
    }
    const ghUser = ghUserParsed.value as { login?: string };
    const owner = ghUser.login;
    if (!owner || !/^[A-Za-z0-9-]{1,39}$/.test(owner)) {
      return NextResponse.json(
        { ok: false, error: "نام کاربری گیت‌هاب شناسایی نشد." },
        { status: 400 }
      );
    }

    // 2. Create Repo if not exists
    const checkRepoRes = await fetch(
      `https://api.github.com/repos/${owner}/${repoName}`,
      {
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "Arbix-Pro-Deployer",
        },
        redirect: "error",
        signal: AbortSignal.timeout(6_000),
      }
    );
    const repositoryMissing = checkRepoRes.status === 404;
    if (repositoryMissing) {
      cancelResponseBody(checkRepoRes);
    } else {
      if (!checkRepoRes.ok) {
        cancelResponseBody(checkRepoRes);
        return NextResponse.json(
          { ok: false, error: "بررسی دسترسی یا وضعیت مخزن گیت‌هاب ناموفق بود؛ هیچ کدی ارسال نشد." },
          { status: 502 },
        );
      }
      const existingRepoParsed = await readBoundedJson(checkRepoRes, 64 * 1024);
      const existingRepo = existingRepoParsed.ok && existingRepoParsed.value &&
        typeof existingRepoParsed.value === "object" && !Array.isArray(existingRepoParsed.value)
        ? existingRepoParsed.value as { private?: unknown }
        : null;
      if (!repositoryVisibilityMatchesRequested(existingRepo?.private, isPrivate)) {
        return NextResponse.json(
          {
            ok: false,
            code: "GITHUB_REPOSITORY_VISIBILITY_MISMATCH",
            error: isPrivate
              ? "مخزن موجود عمومی است؛ برای محافظت از کد، چیزی push نشد. ابتدا مخزن را خصوصی کنید یا صریحاً گزینهٔ مخزن عمومی را انتخاب کنید."
              : "مخزن موجود خصوصی است و با انتخاب عمومی هم‌خوانی ندارد؛ visibility را در GitHub تنظیم کنید. هیچ کدی push نشد.",
          },
          { status: 409 },
        );
      }
    }

    if (repositoryMissing) {
      const createRes = await fetch("https://api.github.com/user/repos", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
          "User-Agent": "Arbix-Pro-Deployer",
        },
        body: JSON.stringify({
          name: repoName,
          description:
            "Arbix Pro — Automated Arbitrage Dashboard (Ready for Render & Koyeb)",
          private: isPrivate,
          auto_init: false,
        }),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });

      if (!createRes.ok) {
        const errorBody = await readBoundedJson(createRes, 16 * 1024);
        const apiMessage = errorBody.ok && errorBody.value && typeof errorBody.value === "object" &&
          typeof (errorBody.value as { message?: unknown }).message === "string"
          ? redactSensitiveText((errorBody.value as { message: string }).message, sensitiveValues, 120)
          : "پاسخ خطای نامعتبر از GitHub";
        return NextResponse.json(
          {
            ok: false,
            error: `خطا در ساخت مخزن گیت‌هاب: ${apiMessage}`,
          },
          { status: 400 }
        );
      }
      const createdRepoParsed = await readBoundedJson(createRes, 64 * 1024);
      const createdRepo = createdRepoParsed.ok && createdRepoParsed.value &&
        typeof createdRepoParsed.value === "object" && !Array.isArray(createdRepoParsed.value)
        ? createdRepoParsed.value as { private?: unknown }
        : null;
      if (!repositoryVisibilityMatchesRequested(createdRepo?.private, isPrivate)) {
        return NextResponse.json(
          {
            ok: false,
            code: "GITHUB_CREATED_REPOSITORY_VISIBILITY_UNCONFIRMED",
            error: "GitHub وضعیت خصوصی/عمومی مخزن تازه را تأیید نکرد؛ برای جلوگیری از ارسال ناخواستهٔ کد، push انجام نشد.",
          },
          { status: 502 },
        );
      }
    }

    // Create an exclusive 0700 workspace so simultaneous deploy requests cannot mix files or credentials.
    workDir = await createPrivateDeployWorkspace();

    // 3. Copy clean project files (excluding .env / secrets / node_modules / .next)
    const cwd = process.cwd();
    const itemsToCopy = [
      "package.json",
      "package-lock.json",
      "tsconfig.json",
      "next.config.ts",
      "postcss.config.mjs",
      "eslint.config.mjs",
      "drizzle.config.json",
      "Dockerfile.cloud",
      ".dockerignore",
      "docker-compose.iran.yml",
      "liara.json",
      "render.yaml",
      "vercel.json",
      "README.md",
      "docs",
      ".env.iran.example",
      "deploy-iran-server.sh",
      "src",
    ];

    for (const item of itemsToCopy) {
      try {
        const srcPath = path.join(/*turbopackIgnore: true*/ cwd, item);
        await fs.access(srcPath);
        const destName = item === "Dockerfile.cloud" ? "Dockerfile" : item;
        const destPath = path.join(workDir, destName);
        await fs.cp(srcPath, destPath, { recursive: true });
      } catch {
        // skip missing optional file
      }
    }

    // Write clean .gitignore
    await fs.writeFile(
      path.join(workDir, ".gitignore"),
      "node_modules\n.next\n.env*\n!.env.iran.example\n",
      "utf8"
    );

    // 4. Initialize Git and Push to User's GitHub Repo
    await execFileAsync("git", ["init", "-b", "main"], { cwd: workDir });
    await execFileAsync("git", ["config", "user.name", "Arbix Pro Bot"], {
      cwd: workDir,
    });
    await execFileAsync(
      "git",
      ["config", "user.email", "deploy@arbixpro.local"],
      { cwd: workDir }
    );
    await execFileAsync("git", ["add", "."], { cwd: workDir });
    await execFileAsync(
      "git",
      ["commit", "-m", "Deploy Arbix Pro for Render & Koyeb"],
      { cwd: workDir }
    );

    // Recheck immediately before upload so a visibility change during workspace preparation cannot expose source.
    const prePushRepoRes = await fetch(
      `https://api.github.com/repos/${owner}/${repoName}`,
      {
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: "application/vnd.github+json",
          "User-Agent": "Arbix-Pro-Deployer",
        },
        redirect: "error",
        signal: AbortSignal.timeout(6_000),
      },
    );
    if (!prePushRepoRes.ok) {
      cancelResponseBody(prePushRepoRes);
      return NextResponse.json(
        { ok: false, code: "GITHUB_PRE_PUSH_CHECK_FAILED", error: "بررسی نهایی مخزن گیت‌هاب ناموفق بود؛ کدی ارسال نشد." },
        { status: 502 },
      );
    }
    const prePushRepoParsed = await readBoundedJson(prePushRepoRes, 64 * 1024);
    const prePushRepo = prePushRepoParsed.ok && prePushRepoParsed.value &&
      typeof prePushRepoParsed.value === "object" && !Array.isArray(prePushRepoParsed.value)
      ? prePushRepoParsed.value as { private?: unknown }
      : null;
    if (!repositoryVisibilityMatchesRequested(prePushRepo?.private, isPrivate)) {
      return NextResponse.json(
        {
          ok: false,
          code: "GITHUB_PRE_PUSH_VISIBILITY_MISMATCH",
          error: "visibility مخزن پیش از ارسال تغییر کرده یا قابل‌تأیید نیست؛ برای حفاظت از کد push انجام نشد.",
        },
        { status: 409 },
      );
    }

    const pushOptions = authenticatedGitHubPushOptions(githubToken, owner, repoName);
    await execFileAsync("git", pushOptions.args, {
      cwd: workDir,
      timeout: 35_000,
      env: pushOptions.env,
    });

    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});

    const repoUrl = `https://github.com/${owner}/${repoName}`;
    const renderOneClickUrl = `https://render.com/deploy?repo=${encodeURIComponent(
      repoUrl
    )}`;
    const koyebOneClickUrl = `https://app.koyeb.com/deploy?type=git&repository=${encodeURIComponent(
      `github.com/${owner}/${repoName}`
    )}&branch=main&name=arbix-pro&builder=dockerfile&ports=3000;http;/&instance_type=free`;

    // 5. Optional: If user also provided Koyeb API Token + Database URL, trigger direct Koyeb API creation!
    let koyebDirectResult: {
      triggered: boolean;
      ok?: boolean;
      message?: string;
    } = { triggered: false };

    if (koyebApiToken) {
      koyebDirectResult.triggered = true;
      try {
        const appRes = await fetch("https://app.koyeb.com/v1/apps", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${koyebApiToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ name: `arbix-${Date.now().toString().slice(-4)}` }),
          redirect: "error",
          signal: AbortSignal.timeout(10_000),
        });
        const appParsed = await readBoundedJson(appRes, 64 * 1024);
        const appJson = appParsed.ok && appParsed.value && typeof appParsed.value === "object" && !Array.isArray(appParsed.value)
          ? appParsed.value as { app?: { id?: string } }
          : {};
        if (appRes.ok && typeof appJson.app?.id === "string" && appJson.app.id.length > 0 && appJson.app.id.length <= 256) {
          const svcRes = await fetch("https://app.koyeb.com/v1/services", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${koyebApiToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              app_id: appJson.app.id,
              definition: {
                name: "arbix-web",
                type: "WEB",
                regions: ["fra"],
                instance_types: [{ scopes: [], type: "free" }],
                scalings: [{ scopes: [], min: 1, max: 1 }],
                ports: [{ port: 3000, protocol: "http" }],
                routes: [{ port: 3000, path: "/" }],
                env: [
                  { key: "NODE_ENV", value: "production" },
                  ...(customDatabaseUrl
                    ? [{ key: "DATABASE_URL", value: customDatabaseUrl }]
                    : []),
                ],
                git: {
                  repository: `github.com/${owner}/${repoName}`,
                  branch: "main",
                  dockerfile: { dockerfile: "Dockerfile" },
                },
              },
            }),
            redirect: "error",
            signal: AbortSignal.timeout(15_000),
          });
          cancelResponseBody(svcRes);
          koyebDirectResult = {
            triggered: true,
            ok: svcRes.ok,
            message: svcRes.ok
              ? "سرویس Koyeb از طریق API رسمی کویب ساخته و در حال بیلد است!"
              : "مخزن ساخته شد؛ برای تکمیل استقرار در کویب روی دکمه زیر بزنید.",
          };
        }
      } catch {
        koyebDirectResult = {
          triggered: true,
          ok: false,
          message: "مخزن گیت‌هاب آماده است؛ از دکمه یک‌کلیکی کویب استفاده کنید.",
        };
      }
    }

    return NextResponse.json({
      ok: true,
      repoUrl,
      renderOneClickUrl,
      koyebOneClickUrl,
      koyebDirectResult,
    });
  } catch (error) {
    if (workDir) await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    console.error("POST /api/deploy/cloud-push failed:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در عملیات استقرار خودکار؛ جزئیات حساس پنهان شده‌اند." },
      { status: 500 }
    );
  }
}
