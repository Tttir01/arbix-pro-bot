import { NextRequest, NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

/**
 * Automates pushing the clean Arbix Pro codebase to the user's GitHub account
 * and generates 1-Click Deploy URLs for Render.com & Koyeb.com (plus optional direct Koyeb API deploy).
 */
export async function POST(request: NextRequest) {
  const workDir = `/tmp/arbix-gh-push-${Date.now()}`;

  try {
    const body = await request.json();
    const githubToken = String(body.githubToken || "").trim();
    const repoName =
      String(body.repoName || "arbix-pro-bot")
        .trim()
        .replace(/[^a-zA-Z0-9-_]/g, "-") || "arbix-pro-bot";
    const isPrivate = body.isPrivate === true; // Public makes 1-click Render/Koyeb buttons work seamlessly without extra OAuth scopes
    const koyebApiToken = String(body.koyebApiToken || "").trim();
    const customDatabaseUrl = String(body.databaseUrl || "").trim();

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
      signal: AbortSignal.timeout(6000),
    });

    if (!ghUserRes.ok) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "توکن گیت‌هاب معتبر نیست یا دسترسی repo ندارد. از تنظیمات GitHub یک Classic Token با تیک repo بسازید.",
        },
        { status: 401 }
      );
    }

    const ghUser = (await ghUserRes.json()) as { login?: string };
    const owner = ghUser.login;
    if (!owner) {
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
      }
    );

    if (checkRepoRes.status === 404) {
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
      });

      if (!createRes.ok) {
        const errText = await createRes.text();
        return NextResponse.json(
          {
            ok: false,
            error: `خطا در ساخت مخزن گیت‌هاب: ${errText.slice(0, 120)}`,
          },
          { status: 400 }
        );
      }
    }

    // 3. Copy clean project files (excluding .env / secrets / node_modules / .next)
    await fs.mkdir(workDir, { recursive: true });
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
      "node_modules\n.next\n.env\n.env.local\n",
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

    const authRemote = `https://x-access-token:${encodeURIComponent(
      githubToken
    )}@github.com/${owner}/${repoName}.git`;

    await execFileAsync("git", ["push", "-f", authRemote, "main"], {
      cwd: workDir,
      timeout: 35_000,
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
        });
        const appJson = (await appRes.json()) as { app?: { id?: string } };
        if (appRes.ok && appJson.app?.id) {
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
          });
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
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
    console.error("POST /api/deploy/cloud-push error:", error);
    return NextResponse.json(
      {
        ok: false,
        error:
          error instanceof Error
            ? `خطا در ارسال کد به گیت‌هاب: ${error.message.slice(0, 140)}`
            : "خطا در عملیات استقرار خودکار",
      },
      { status: 500 }
    );
  }
}
