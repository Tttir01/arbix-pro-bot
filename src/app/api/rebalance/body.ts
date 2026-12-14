import { NextResponse } from "next/server";
import { readBoundedJson } from "@/lib/bounded-json";

export async function parseRebalanceBody(request: Request) {
  const parsed = await readBoundedJson(request, 16 * 1024);
  if (!parsed.ok) {
    const tooLarge = parsed.reason === "too_large";
    return {
      response: NextResponse.json(
        { ok: false, code: tooLarge ? "REBALANCE_BODY_TOO_LARGE" : "INVALID_REBALANCE_BODY" },
        { status: tooLarge ? 413 : 400, headers: { "Cache-Control": "no-store" } },
      ),
    } as const;
  }
  if (!parsed.value || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return {
      response: NextResponse.json(
        { ok: false, code: "INVALID_REBALANCE_BODY" },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      ),
    } as const;
  }
  return { body: parsed.value as Record<string, unknown> } as const;
}
