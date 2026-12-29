import { recoveryFailure } from "../../../lib/recovery-mail";
import { siteOrigin } from "../../../lib/site";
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
        .update("recovery:" + body.action + ":" + ip)
        .digest("hex"),
      p_max: 5,
    });
    if (limit.error) return fail("Recovery service unavailable. Please retry later.", 503);
    if (limit.data !== true)
      return fail("Too many attempts. Wait ten minutes before trying again.", 429);
    const email = z.string().trim().email().max(254).safeParse(body.email);
    const auth = authClient().auth;
    if (body.action === "recover") {
      if (!email.success) return fail("Check the email address.");
      const { error } = await auth.resetPasswordForEmail(email.data, {
        redirectTo: siteOrigin() + "/admin/login",
      });
      const issue = error && recoveryFailure(error);
      const result = issue ? fail(issue.error, issue.status) : out({ ok: true });
      result.headers.set("X-Operation", "admin.recover." + (issue?.reason ?? "requested"));
      return result;
    }

    if (!z.string().min(12).max(128).safeParse(body.password).success)
      return fail("Choose a password of 12 to 128 characters.");
    const invalid = () => fail("Invalid or expired recovery link or code. Request a fresh email.");
    let token: string;
    if (body.access !== undefined) {
      // Default ConfirmationURL. Never trust fragment claims or accept refresh tokens.
      if (typeof body.access !== "string" || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(body.access))
        return invalid();
      token = body.access;
    } else {
      // Verify only when submitted, so visiting a custom link cannot consume it.
      const hash = z.string().regex(/^[a-zA-Z0-9_-]{32,256}$/).safeParse(body.tokenHash);
      const code = z.string().regex(/^\d{6,10}$/).safeParse(body.code);
      const proof = hash.success ? { token_hash: hash.data } :
        email.success && code.success ? { email: email.data, token: code.data } : null;
      if (!proof) return invalid();
      const verified = await auth.verifyOtp({ ...proof, type: "recovery" });
      if (verified.error?.status === 429)
        return fail("Too many verification attempts. Wait before requesting a fresh email.", 429);
      if (verified.error || !verified.data.session) return invalid();
      token = verified.data.session.access_token;
    }
    const { data, error } = await auth.getUser(token);
    if (error || !data.user?.email_confirmed_at || !(await roleOf(data.user.id)))
      return invalid();
    // The user's bearer token alone authorizes this update. Supabase enforces
    // password policy and MFA. Never use an admin override or a client-supplied ID.
    const changed = await fetch(new URL("/auth/v1/user", process.env.SUPABASE_URL), {
      method: "PUT",
      headers: {
        apikey: process.env.SUPABASE_ANON_KEY!,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ password: body.password }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!changed.ok)
      return fail("Password change declined. Use a different strong password and a fresh email. If MFA is required, contact the owner.");
    await client.auth.admin.signOut(token, "global").catch(() => {});
    const response = out({ ok: true });
    response.cookies.delete(sessionCookie);
    return response;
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
