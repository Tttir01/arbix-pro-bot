import { NextResponse } from "next/server";
import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";

export async function GET() {
  const tmpArchive = `/tmp/arbix-pro-iran-${Date.now()}.tar.gz`;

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

    const buffer = await fs.readFile(tmpArchive);
    await fs.unlink(tmpArchive).catch(() => {});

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
    await fs.unlink(tmpArchive).catch(() => {});
    console.error("GET /api/deploy/bundle error:", error);
    return NextResponse.json(
      { ok: false, error: "خطا در آماده‌سازی بسته نصب سرور ایران" },
      { status: 500 }
    );
  }
}
