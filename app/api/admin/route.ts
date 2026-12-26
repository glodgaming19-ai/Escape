import { traced } from "../../../rental/monitor";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { roleOf, authClient, sessionCookie } from "../../../lib/admin";
import { db, configured, localMode } from "../../../lib/db";
import { localSignIn } from "../../../lib/local-data";
import { allowedOrigin } from "../../../lib/request-origin";
const out = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status = 400) => out({ error }, status);
async function handle(req: NextRequest) {
  if (Number(req.headers.get("content-length")) > 4096)
    return Response.json({ error: "Request too large." }, { status: 413 });
  if (!allowedOrigin(req, true)) return fail("Invalid origin.", 403);
  const raw = await req.text();
  if (raw.length > 4096) return fail("Request too large.", 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("Invalid request.");
  }
  if (body?.action === "logout") {
    const response = out({ ok: true });
    response.cookies.delete(sessionCookie);
    const token = req.cookies.get(sessionCookie)?.value;
    if (token && configured() && !localMode())
      await db()
        .auth.admin.signOut(token, "local")
        .catch(() => {});
    return response;
  }
  if (!configured() || (!localMode() && !process.env.SUPABASE_ANON_KEY))
    return fail(
      "Staff sign-in is not configured. Contact the site owner.",
      503,
    );
  const client = db();
  if (body?.action === "recover" || body?.action === "reset") {
    if (localMode())
      return fail("Recovery is available on the hosted staff site.");
    const ip =
      req.headers.get("x-vercel-forwarded-for") ||
      req.headers.get("x-real-ip") ||
      "local";
    const limit = await client.rpc("consume_limit", {
      p_key: createHash("sha256")
        .update("recovery:" + ip)
        .digest("hex"),
      p_max: 5,
    });
    if (limit.data !== true)
      return fail("Please wait before trying again.", 429);
    const email = z.string().email().max(254).safeParse(body.email);
    if (!email.success) return fail("Check the email address.");
    const auth = authClient();
    if (body.action === "recover") {
      const { error } = await auth.auth.resetPasswordForEmail(email.data);
      if (error && (!error.status || error.status >= 500))
        return fail(
          "Password recovery is temporarily unavailable. Please retry.",
          503,
        );
      return out({ ok: true });
    }
    if (
      !z.string().min(12).max(128).safeParse(body.password).success ||
      !z
        .string()
        .regex(/^\d{6,10}$/)
        .safeParse(body.code).success
    )
      return fail(
        "Enter the recovery code and at least 12 password characters.",
      );
    const verified = await auth.auth.verifyOtp({
      email: email.data,
      token: body.code,
      type: "recovery",
    });
    if (!verified.data.user || !(await roleOf(verified.data.user.id)))
      return fail("Invalid or expired recovery code.");
    const changed = await auth.auth.updateUser({ password: body.password });
    await auth.auth.signOut();
    return changed.error
      ? fail("Unable to update this password. Contact the owner.")
      : out({ ok: true });
  }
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
      const auth = authClient();
      const { data, error } = await auth.auth.signInWithPassword(input.data);
      if (!error && data.session && data.user) {
        if (data.user.email_confirmed_at && (await roleOf(data.user.id))) {
          const factor = data.user.factors?.find(
            (f) => f.status === "verified",
          );
          if (factor) {
            if (
              factor.factor_type !== "totp" ||
              !/^\d{6}$/.test(body.totp || "")
            )
              return fail("Enter your authenticator code.", 401);
            const elevated = await auth.auth.mfa.challengeAndVerify({
              factorId: factor.id,
              code: body.totp,
            });
            if (elevated.data) session = elevated.data;
          } else session = data.session;
        }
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
  return fail("Unknown request.", 404);
}

export const POST = traced("admin", handle);
