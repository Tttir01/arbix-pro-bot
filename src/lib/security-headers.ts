export interface ResponseSecurityHeader {
  key: string;
  value: string;
}

export const API_CACHE_HEADERS: ResponseSecurityHeader[] = [
  { key: "Cache-Control", value: "no-store" },
];

export function getResponseSecurityHeaders(production: boolean): ResponseSecurityHeader[] {
  const headers: ResponseSecurityHeader[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  ];
  if (production) {
    headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000" });
  }
  return headers;
}
