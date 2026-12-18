import type { NextConfig } from "next";
import { API_CACHE_HEADERS, getResponseSecurityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/:path*",
        headers: getResponseSecurityHeaders(process.env.NODE_ENV === "production"),
      },
      {
        source: "/api/:path*",
        headers: API_CACHE_HEADERS,
      },
    ];
  },
};

export default nextConfig;
