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

/**
 * Generates a clean, ready-to-upload .zip package for Browser Drag-and-Drop Deployment
 * on Iranian Cloud Platforms (Liara.ir / Chabokan.net) — ZERO Vercel or GitHub login required!
 */
export async function GET() {
  const releaseGeneration = tryAcquireDeployArchiveGeneration();
  if (!releaseGeneration) {
    return NextResponse.json({ ok: false, error: "An installer archive is already being prepared." }, { status: 429, headers: { "Cache-Control": "no-store" } });
  }
  const tmpZip = path.join(os.tmpdir(), `arbix-pro-liara-${randomUUID()}.zip`);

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

    await execFileAsync("zip", ["-rq", tmpZip, ...existingItems], {
      cwd,
      timeout: 25_000,
    });

    const { size } = await fs.stat(tmpZip);
    if (!isAllowedDeployArchiveSize(size)) {
      return NextResponse.json(
        { ok: false, error: "Installer archive exceeds the configured size limit." },
        { status: 503, headers: { "Cache-Control": "no-store" } },
      );
    }
    const buffer = await fs.readFile(tmpZip);

    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition":
          'attachment; filename="arbix-pro-iran-browser-upload.zip"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("GET /api/deploy/zip error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در ساخت فایل ZIP پروژه" },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  } finally {
    await fs.unlink(tmpZip).catch(() => {});
    releaseGeneration();
  }
}
