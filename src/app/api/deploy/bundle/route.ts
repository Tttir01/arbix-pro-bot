import { safeErrorCategory } from "@/lib/safe-error";
import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { randomUUID } from "node:crypto";
import { isAllowedDeployArchiveSize, tryAcquireDeployArchiveGeneration } from "@/lib/deploy-archive-safety";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

export async function GET() {
  const releaseGeneration = tryAcquireDeployArchiveGeneration();
  if (!releaseGeneration) {
    return NextResponse.json({ ok: false, error: "An installer archive is already being prepared." }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }
  const tmpArchive = path.join(os.tmpdir(), `arbix-pro-iran-${randomUUID()}.tar.gz`);

  try {
    const cwd = process.cwd();
    const candidates = [
      "package.json",
      "package-lock.json",
      "tsconfig.json",
      "next.config.ts",
      "postcss.config.mjs",
      "eslint.config.mjs",
      "drizzle.config.json",
      "Dockerfile",
      ".dockerignore",
      ".gitignore",
      "docker-compose.iran.yml",
      "liara.json",
      "README.md",
      "docs",
      "render.yaml",
      "vercel.json",
      ".env.iran.example",
      "deploy-iran-server.sh",
      "src",
    ];

    const existingItems: string[] = [];
    for (const item of candidates) {
      try {
        await fs.access(path.join(/*turbopackIgnore: true*/ cwd, item));
        existingItems.push(item);
      } catch {
        // skip optional missing file
      }
    }

    await execFileAsync(
      "tar",
      ["-czf", tmpArchive, ...existingItems],
      { cwd, timeout: 25_000 }
    );

    const { size } = await fs.stat(tmpArchive);
    if (!isAllowedDeployArchiveSize(size)) {
      return NextResponse.json(
        { ok: false, error: "Installer archive exceeds the configured size limit." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const buffer = await fs.readFile(tmpArchive);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition":
          'attachment; filename="arbix-pro-iran-server.tar.gz"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/deploy/bundle error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در آماده‌سازی بسته نصب سرور ایران" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    await fs.unlink(tmpArchive).catch(() => {});
    releaseGeneration();
  }
}
