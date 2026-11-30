import { createHash, randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db, configured } from "../../../lib/db";
import { checkoutMode, paymentInstructions } from "../../../lib/checkout";
import { addOns, phone } from "../../../lib/customer-details";
import { allowedOrigin } from "../../../lib/request-origin";
export const dynamic = "force-dynamic";
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const token = z.string().regex(/^[a-f0-9]{64}$/);
const day = z.string().date();
const iso = z.string().datetime({ offset: true });
const name = z.string().trim().min(2).max(100);
const email = z
  .string()
  .trim()
  .email()
  .max(254)
  .transform((v) => v.toLowerCase());
const detail = z.string().trim().min(5).max(2000);
const safeFields =
  "id,reference,name,plan_name,platform,minutes,total,starts_at,ends_at,status,payment,created_at,payment_required,checkout_expires_at,upi_state,session_start,session_end";
const out = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status = 400) => out({ error }, status);
function ip(req: NextRequest) {
  return (
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || "local"
  );
}
async function limit(req: NextRequest, operation: string, max: number) {
  const { data, error } = await db().rpc("consume_limit", {
    p_key: hash(ip(req) + ":" + operation),
    p_max: max,
  });
  return !error && data === true;
}
async function tracked(key: string) {
  return await db()
    .from("bookings")
    .select(safeFields)
    .eq("tracking_hash", hash(key))
    .maybeSingle();
}
export async function GET(req: NextRequest) {
  if (!configured())
    return fail("Live booking is temporarily unavailable.", 503);
  const { searchParams: q } = req.nextUrl;
  if (q.get("action") === "slots") {
    const input = z
      .object({ date: day, plan: z.string().max(48).min(1) })
      .safeParse({ date: q.get("date"), plan: q.get("plan") });
    if (!input.success) return fail("Select a valid date and plan.");
    if (!(await limit(req, "slots", 180)))
      return fail("Please try again in a few minutes.", 429);
    await db().rpc("arena_expire_checkout");
    const { data, error } = await db().rpc("arena_slots", {
      p_day: input.data.date,
      p_plan: input.data.plan,
    });
    return error ? fail("Could not load available times.", 503) : out(data);
  }
  if (q.get("action") === "days") {
    const input = z
      .object({ first: day, last: day, plan: z.string().min(1).max(48) })
      .refine(
        (v) =>
          v.last >= v.first &&
          Date.parse(v.last) - Date.parse(v.first) < 90 * 86400000,
      )
      .safeParse({
        first: q.get("first"),
        last: q.get("last"),
        plan: q.get("plan"),
      });
    if (!input.success) return fail("Select a valid calendar range.");
    if (!(await limit(req, "days", 60)))
      return fail("Please try again in a few minutes.", 429);
    const { first, last, plan } = input.data;
    await db().rpc("arena_expire_checkout");
    const { data, error } = await db().rpc("arena_days", {
      p_first: first,
      p_last: last,
      p_plan: plan,
    });
    return error ? fail("Could not load available dates.", 503) : out(data);
  }
  return fail("Unknown action.", 404);
}
export async function POST(req: NextRequest) {
  if (!configured()) return fail("This form is temporarily unavailable.", 503);
  if (!allowedOrigin(req)) return fail("Invalid origin.", 403);
  const raw = await req.text();
  if (raw.length > 10000) return fail("Request is too large.", 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail("Invalid request.");
  }
  const action = body?.action;
  if (
    ![
      "book",
      "track",
      "change",
      "contact",
      "custom",
      "giveaway",
      "payment",
    ].includes(action)
  )
    return fail("Unknown action.", 404);
  if (!(await limit(req, action, action === "track" ? 30 : 8)))
    return fail("Too many requests. Please try again later.", 429);
  const client = db();
  if (action === "book") {
    const input = z
      .object({
        plan: z.string().min(1).max(48),
        start: iso,
        expected: z.number().int().min(0).max(100000000),
        name,
        email,
        phone,
        instagram: z.string().trim().max(50),
        notes: z.string().trim().max(2000),
        eligible: z.literal(true),
        terms: z.literal(true),
        website: z.literal("").default(""),
      })
      .safeParse(body);
    if (!input.success)
      return fail(
        "Check your contact details and confirm the booking conditions.",
      );
    const v = input.data;
    const key = randomBytes(32).toString("hex");
    const localDay = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Kolkata",
    })
      .format(new Date(v.start))
      .replaceAll("-", "");
    const reference =
      "ESC-" + localDay + "-" + randomBytes(4).toString("hex").toUpperCase();
    const { data: created, error } = await client.rpc("arena_book_checkout", {
      p_plan: v.plan,
      p_start: v.start,
      p_name: v.name,
      p_email: v.email,
      p_phone: v.phone,
      p_payment_required: checkoutMode() !== "none",
      p_instagram: v.instagram,
      p_notes: v.notes,
      p_hash: hash(key),
      p_reference: reference,
      p_eligible: v.eligible,
      p_expected: v.expected,
    });
    if (error?.code === "22023")
      return fail(
        "This package price changed. Reload the booking page and review the new price.",
        409,
      );
    if (error)
      return error.code === "23P01"
        ? fail(
            "This slot has just been reserved or is no longer available. Please choose another time.",
            409,
          )
        : fail(
            "Booking could not be submitted. Please check availability and try again.",
            400,
          );
    const row = Array.isArray(created) ? created[0] : created;
    if (!row) return fail("Could not read the new booking.", 503);
    const booking = Object.fromEntries(
      safeFields.split(",").map((field) => [field, row[field]]),
    );
    const checkout = row.payment_required
      ? await paymentInstructions(row.total, row.reference)
      : null;
    return out({ booking, key, checkout }, 201);
  }
  if (action === "payment" || action === "giveaway") {
    const key = token.safeParse(body.key);
    if (!key.success) return fail("Use your private booking link to continue.");
    if (action === "payment") {
      const reference = z
        .string()
        .trim()
        .regex(/^\d{12}$/)
        .safeParse(body.reference);
      if (!reference.success)
        return fail("Enter the 12-digit UPI reference (UTR).");
      const { error } = await client.rpc("arena_submit_upi", {
        p_hash: hash(key.data),
        p_reference: reference.data,
      });
      return error
        ? fail(
            "This payment can no longer be submitted. Check your booking status and contact Escape if you already paid.",
            409,
          )
        : out({ ok: true });
    }
    if (body.eligible !== true) return fail("Accept the giveaway rules first.");
    const { error } = await client.rpc("arena_enter_after_play", {
      p_hash: hash(key.data),
    });
    if (!error) return out({ ok: true }, 201);
    if (error.code === "42501")
      return fail(
        "Finish at least 30 minutes in a completed session before entering.",
        403,
      );
    if (error.code === "22023")
      return fail("Giveaway registration is closed.", 403);
    if (error.code === "23505")
      return fail("Your giveaway entry is already on file.", 409);
    return fail("Could not save the giveaway entry.", 503);
  }
  if (action === "custom") {
    const input = z
      .object({
        name,
        email,
        phone,
        platform: z.enum(["ps5", "pc"]),
        game: z.string().trim().min(1).max(100),
        minutes: z.number().int().min(15).max(720).multipleOf(15),
        addons: z.array(z.enum(addOns)).max(addOns.length),
        preferred: day.optional(),
        notes: z.string().trim().max(1500),
        website: z.literal("").default(""),
      })
      .safeParse(body);
    if (!input.success)
      return fail(
        "Check your contact information, platform, game and duration.",
      );
    const {
      name: customer,
      email: address,
      phone: number,
      notes,
      website: _,
      ...request
    } = input.data;
    const { error } = await client.from("inbox").insert({
      kind: "custom",
      name: customer,
      email: address,
      phone: number,
      message: notes || "Custom gaming session",
      custom_details: request,
    });
    if (error) return fail("Could not save the request.", 503);
    await client
      .from("notifications")
      .insert({ message: "New custom session request" });
    return out({ ok: true }, 201);
  }
  if (action === "track" || action === "change") {
    const input = token.safeParse(body.key);
    if (!input.success) return fail("Enter a valid tracking key.");
    await client.rpc("arena_expire_checkout");
    const { data, error } = await tracked(input.data);
    if (error) return fail("Could not load this booking.", 503);
    if (!data) return fail("Booking not found.", 404);
    if (action === "change") {
      const change = z
        .object({
          kind: z.enum(["cancellation", "rescheduling"]),
          message: detail,
        })
        .safeParse(body);
      if (
        !change.success ||
        ![
          "pending",
          "under review",
          "confirmed",
          "ready",
          "rescheduled",
        ].includes(data.status)
      )
        return fail("This booking cannot accept that request.");
      const { error: e } = await client.from("inbox").insert({
        kind: change.data.kind,
        message: change.data.message,
        booking_id: data.id,
      });
      if (e) return fail("Could not save your request.", 503);
      await client.from("notifications").insert({
        message: change.data.kind + " requested for " + data.reference,
      });
      return out({ ok: true });
    }
    const [history, requests] = await Promise.all([
      client
        .from("booking_status_history")
        .select("status,created_at")
        .eq("booking_id", data.id)
        .order("id"),
      client
        .from("inbox")
        .select("kind,status,created_at")
        .eq("booking_id", data.id)
        .order("created_at"),
    ]);
    const payable =
      data.payment_required &&
      data.payment === "unpaid" &&
      ["pending", "under review"].includes(data.status) &&
      data.upi_state !== "submitted" &&
      Date.parse(data.checkout_expires_at) > Date.now();
    return out({
      booking: data,
      checkout: payable
        ? await paymentInstructions(data.total, data.reference)
        : null,
      history: history.data ?? [],
      requests: requests.data ?? [],
    });
  }
  const input = z
    .object({
      name,
      email,
      message: detail,
      website: z.literal("").default(""),
    })
    .safeParse(body);
  if (!input.success) return fail("Check your name, email and message.");
  const { error } = await client.from("inbox").insert({
    kind: "contact",
    name: input.data.name,
    email: input.data.email,
    message: input.data.message,
  });
  if (error) return fail("Could not save your message.", 503);
  await client.from("notifications").insert({ message: "New contact request" });
  return out({ ok: true }, 201);
}
