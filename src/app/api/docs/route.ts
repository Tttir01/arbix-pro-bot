import { safeErrorCategory } from "@/lib/safe-error";
import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const downloadDoc = searchParams.get("download");

    const cwd = process.cwd();
    const androidPath = path.join(
      /*turbopackIgnore: true*/ cwd,
      "docs/GUIDE_ANDROID_FA.md"
    );
    const computerPath = path.join(
      /*turbopackIgnore: true*/ cwd,
      "docs/GUIDE_COMPUTER_FA.md"
    );
    const readmePath = path.join(/*turbopackIgnore: true*/ cwd, "README.md");

    if (downloadDoc === "android") {
      const content = await fs.readFile(androidPath, "utf8");
      return new NextResponse(content, {
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": 'attachment; filename="GUIDE_ANDROID_FA.md"',
        },
      });
    }

    if (downloadDoc === "computer") {
      const content = await fs.readFile(computerPath, "utf8");
      return new NextResponse(content, {
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": 'attachment; filename="GUIDE_COMPUTER_FA.md"',
        },
      });
    }

    const [androidMd, computerMd, readmeMd] = await Promise.all([
      fs.readFile(androidPath, "utf8"),
      fs.readFile(computerPath, "utf8"),
      fs.readFile(readmePath, "utf8"),
    ]);

    return NextResponse.json({
      ok: true,
      files: {
        androidPath: "docs/GUIDE_ANDROID_FA.md",
        computerPath: "docs/GUIDE_COMPUTER_FA.md",
        readmePath: "README.md",
      },
      androidMd,
      computerMd,
      readmeMd,
    });
  } catch (error) {
    console.error("GET /api/docs error:", safeErrorCategory(error));
    return NextResponse.json(
      { ok: false, error: "خطا در خواندن فایل‌های راهنما" },
      { status: 500 }
    );
  }
}
