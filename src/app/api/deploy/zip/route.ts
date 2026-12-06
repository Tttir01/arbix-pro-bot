import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

/**
 * Generates a clean, ready-to-upload .zip package for Browser Drag-and-Drop Deployment
 * on Iranian Cloud Platforms (Liara.ir / Chabokan.net) — ZERO Vercel or GitHub login required!
 */
export async function GET() {
  const tmpZip = `/tmp/arbix-pro-liara-${Date.now()}.zip`;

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

    const buffer = await fs.readFile(tmpZip);
    await fs.unlink(tmpZip).catch(() => {});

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
    await fs.unlink(tmpZip).catch(() => {});
    console.error("GET /api/deploy/zip error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در ساخت فایل ZIP پروژه" },
      { status: 500 }
    );
  }
}
