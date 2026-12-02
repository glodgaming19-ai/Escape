import type { NextRequest } from "next/server";

export function allowedOrigin(request: NextRequest, requireOrigin = false) {
  const origin = request.headers.get("origin");
  if (!origin) return !requireOrigin;
  if (origin === request.nextUrl.origin || origin === process.env.SITE_URL)
    return true;
  try {
    const parsed = new URL(origin);
    // Vercel can build nextUrl with an internal hostname. Browser Origin and
    // the request's public Host must match exactly for an HTTPS alias.
    if (
      origin === parsed.origin &&
      parsed.protocol === "https:" &&
      parsed.host === request.headers.get("host")
    )
      return true;
  } catch {
    return false;
  }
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
