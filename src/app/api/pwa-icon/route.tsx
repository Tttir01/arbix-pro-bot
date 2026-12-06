import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const rawSize = Number(searchParams.get("size") ?? "192");
  const size = rawSize === 512 ? 512 : 192;
  const fontSize = size === 512 ? 170 : 66;
  const subSize = size === 512 ? 52 : 20;
  const radius = size === 512 ? 112 : 42;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          background: "linear-gradient(135deg, #060A12 0%, #0D1F2D 55%, #064E3B 100%)",
          borderRadius: `${radius}px`,
          border: `${size === 512 ? 12 : 5}px solid #10B981`,
          color: "#10B981",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            fontSize: `${fontSize}px`,
            fontWeight: 900,
            letterSpacing: "-2px",
            lineHeight: 1,
            color: "#34D399",
            display: "flex",
          }}
        >
          AX
        </div>
        <div
          style={{
            marginTop: size === 512 ? "18px" : "6px",
            fontSize: `${subSize}px`,
            fontWeight: 700,
            color: "#E2E8F0",
            display: "flex",
          }}
        >
          ARBIX PRO
        </div>
      </div>
    ),
    {
      width: size,
      height: size,
    }
  );
}
