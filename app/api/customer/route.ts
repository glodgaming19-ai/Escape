import {
  summarizePayment,
  type PaymentRecord,
} from "../../../lib/booking-finance";
import { paymentRows } from "../../../lib/receipt-data";
import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { configured, db } from "../../../lib/db";
import { allowedOrigin } from "../../../lib/request-origin";
import {
  codeDigest,
  customerSession,
  emailKey,
  newCode,
  newSession,
  portalCookie,
  portalEnabled,
  portalSecret,
  sendVerificationEmail,
  sessionDigest,
} from "../../../lib/customer-portal";

export const dynamic = "force-dynamic";
const noStore = { "Cache-Control": "private, no-store" };
const respond = (value: unknown, status = 200) =>
  NextResponse.json(value, { status, headers: noStore });
const error = (message: string, status: number) =>
  respond({ error: message }, status);
const encoding = {
  httpOnly: true,
  sameSite: "strict",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;
const identity = z
  .string()
  .trim()
  .max(254)
  .email()
  .transform((email) => email.toLowerCase());
const bookingFields =
  "id,reference,plan_id,plan_name,platform,booking_mode,minutes,total,starts_at,ends_at,status,payment,checkout_expires_at,rental_collected_at,rental_returned_at";

export async function GET(req: NextRequest) {
  const active = configured() && portalEnabled();
  if (!active || !req.cookies.has(portalCookie))
    return respond({
      emailConfigured: active,
      mobileConfigured: false,
      session: null,
    });
  const session = await customerSession(req);
  if (!session)
    return respond({
      emailConfigured: true,
      mobileConfigured: false,
      session: null,
    });
  const client = db();
  const [bookings, events] = await Promise.all([
    client
      .rpc("arena_owned_bookings", { p_email: session.email })
      .select(bookingFields)
      .order("starts_at", { ascending: false })
      .limit(100),
    client
      .from("giveaway_entries")
      .select("status")
      .eq("email", session.email)
      .limit(1),
  ]);
  if (bookings.error || !Array.isArray(bookings.data))
    return error("Could not load your bookings. Try again.", 503);
  const settled = bookings.data.filter((booking) =>
    ["received", "refunded"].includes(booking.payment),
  );
  const ledger = settled.length
    ? await paymentRows(
        client,
        settled.map((booking) => booking.id),
      )
    : null;
  const paymentByBooking = new Map<string, PaymentRecord[]>();
  for (const row of ledger?.data ?? []) {
    const existing = paymentByBooking.get(row.booking_id) ?? [];
    existing.push(row);
    paymentByBooking.set(row.booking_id, existing);
  }
  return respond({
    emailConfigured: true,
    mobileConfigured: false,
    session,
    bookings: bookings.data.map((booking) => ({
      ...booking,
      ...(booking.payment === "received" && !ledger?.error
        ? {
            paid_amount: summarizePayment(
              booking,
              paymentByBooking.get(booking.id) ?? [],
            ).received,
          }
        : {}),
    })),
    giveaway: events.data?.[0] ?? null,
  });
}

export async function POST(req: NextRequest) {
  if (!allowedOrigin(req, true)) return error("Invalid origin.", 403);
  let body: Record<string, unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 1024) return error("Request too large.", 413);
    body = z.record(z.string(), z.unknown()).parse(JSON.parse(raw));
  } catch {
    return error("Invalid verification request.", 400);
  }
  if (body.action === "logout") {
    const token = req.cookies.get(portalCookie)?.value;
    if (configured() && token && /^[a-f0-9]{64}$/.test(token)) {
      const result = await db()
        .from("arena_customer_sessions")
        .delete()
        .eq("token_digest", sessionDigest(token));
      if (result.error)
        return error("Could not end your session. Try again.", 503);
    }
    const response = respond({ ok: true });
    response.cookies.set(portalCookie, "", { ...encoding, maxAge: 0 });
    return response;
  }
  const secret = portalSecret();
  if (!configured() || !portalEnabled() || !secret)
    return error("Email verification is not configured.", 503);
  if (body.action !== "request" && body.action !== "verify")
    return error("Unknown verification action.", 400);
  const address = identity.safeParse(body.email);
  if (!address.success) return error("Enter a valid email address.", 400);
  const client = db();
  const key = emailKey(address.data, secret);
  const ip = (req.headers.get("x-vercel-forwarded-for") || "local")
    .split(",")[0]
    .trim();
  const rate = (scope: string, value: string, max: number) =>
    client.rpc("consume_limit", {
      p_key: emailKey("portal:" + scope + ":" + value, secret),
      p_max: max,
    });
  const [byIP, byAddress] = await Promise.all([
    rate(body.action + ":ip", ip, body.action === "request" ? 12 : 40),
    rate(body.action + ":address", key, body.action === "request" ? 5 : 25),
  ]);
  if (byIP.error || byAddress.error)
    return error("Verification is temporarily unavailable.", 503);
  if (!byIP.data || !byAddress.data)
    return error("Too many attempts. Try again in a few minutes.", 429);
  if (body.action === "request") {
    const code = newCode();
    const saved = await client.rpc("arena_customer_challenge", {
      p_email_key: key,
      p_digest: codeDigest(address.data, code, secret),
    });
    if (saved.error)
      return error("Verification is temporarily unavailable.", 503);
    if (saved.data === true)
      after(async () => {
        try {
          await sendVerificationEmail(address.data, code);
        } catch {
          console.error(
            "Customer verification provider could not accept delivery",
          );
        }
      });
    return respond({ ok: true, resendAfterSeconds: 60 });
  }
  if (typeof body.code !== "string" || !/^\d{6}$/.test(body.code))
    return error("Enter the six-digit code.", 400);
  const token = newSession();
  const result = await client.rpc("arena_customer_verify", {
    p_email_key: key,
    p_digest: codeDigest(address.data, body.code, secret),
    p_email: address.data,
    p_session: sessionDigest(token),
  });
  if (result.error)
    return error("Verification is temporarily unavailable.", 503);
  if (!result.data)
    return error(
      "The code is invalid, expired or has too many attempts. Request a new code.",
      401,
    );
  const next = respond({ ok: true });
  next.cookies.set(portalCookie, token, { ...encoding, maxAge: 1800 });
  return next;
}
