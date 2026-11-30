import type { NextRequest } from "next/server";

export function allowedOrigin(request: NextRequest, requireOrigin = false) {
  const origin = request.headers.get("origin");
  if (!origin) return !requireOrigin;
  if (origin === request.nextUrl.origin || origin === process.env.SITE_URL)
    return true;
  if (process.env.NODE_ENV !== "development") return false;
  try {
    const parsed = new URL(origin);
    return (
      parsed.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) &&
      parsed.host === request.headers.get("host")
    );
  } catch {
    return false;
  }
}
