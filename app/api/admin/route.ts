import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { authClient, sessionCookie } from "../../../lib/admin";
import { db, localMode } from "../../../lib/db";
import { localSignIn } from "../../../lib/local-data";
import { allowedOrigin } from "../../../lib/request-origin";
const out = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status = 400) => out({ error }, status);
export async function POST(req: NextRequest) {
  if (!allowedOrigin(req, true)) return fail("Invalid origin.", 403);
  const body = await req.json().catch(() => null),
    client = db();
  if (body?.action === "login") {
    const input = z
      .object({
        email: z.string().email().max(254),
        password: z.string().min(1).max(256),
      })
      .safeParse(body);
    if (!input.success) return fail("Enter your admin credentials.");
    const key = createHash("sha256")
      .update("login:" + (req.headers.get("x-vercel-forwarded-for") || "local"))
      .digest("hex");
    const attempt = await client.rpc("consume_limit", {
      p_key: key,
      p_max: 12,
    });
    if (attempt.data !== true)
      return fail("Too many attempts. Try again later.", 429);
    let session;
    if (localMode()) {
      session = await localSignIn(input.data.email, input.data.password);
    } else {
      const { data, error } = await authClient().auth.signInWithPassword(
        input.data,
      );
      if (!error && data.session && data.user) {
        const { data: profile } = await client
          .from("profiles")
          .select("id")
          .eq("id", data.user.id)
          .eq("role", "admin")
          .maybeSingle();
        if (profile) session = data.session;
      }
    }
    if (!session) return fail("Invalid admin credentials.", 401);
    const response = out({ ok: true });
    response.cookies.set(sessionCookie, session.access_token, {
      httpOnly: true,
      sameSite: "strict",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: session.expires_in,
    });
    return response;
  }
  if (body?.action === "logout") {
    const response = out({ ok: true });
    response.cookies.delete(sessionCookie);
    return response;
  }
  return fail("Unknown request.", 404);
}
