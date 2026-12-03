import { summarizePayment } from "../../../lib/booking-finance";
import { receiptLedger } from "../../../lib/receipt-data";
import { readAvailability } from "../../../lib/availability-read";
import { customerSession } from "../../../lib/customer-portal";
import { promoError } from "../../../lib/booking-promo";
import { availabilityMessage } from "../../../lib/availability";
import { createHash, randomBytes } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { content, db, configured } from "../../../lib/db";
import {
  checkoutMode,
  gatewayInstructions,
  initializeGatewayCheckout,
  testPaymentInstructions,
} from "../../../lib/checkout";
import { addOns, phone } from "../../../lib/customer-details";
import { famGatewayEnabled, verifyOrder } from "../../../lib/famgateway";
import {
  invoicePdf,
  admissionPdf,
  admissionAvailable,
  ticketBarcode,
  ticketQR,
  type Ticket,
} from "../../../lib/tickets";
import { allowedOrigin } from "../../../lib/request-origin";
import {
  deliveryCapabilities,
  deliveryTrackingKey,
  dispatchTicketDeliveries,
} from "../../../lib/ticket-delivery";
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
  "id,reference,name,plan_id,plan_name,platform,minutes,total,base_price,discount,additional_charges,offline_method,starts_at,ends_at,status,payment,created_at,payment_required,checkout_expires_at,upi_state,payment_provider,session_start,session_end,session_paused_at,delivery_preference,booking_mode,rental_collected_at,rental_returned_at,checkout_replaced";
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
async function tracked(key: string, allowDeliveryLink = false) {
  const client = db();
  const primary = await client
    .from("bookings")
    .select(safeFields)
    .eq("tracking_hash", hash(key))
    .maybeSingle();
  if (primary.error || primary.data || !allowDeliveryLink) return primary;
  const alias = await client
    .from("bookings")
    .select(safeFields)
    .eq("delivery_tracking_hash", hash(key))
    .in("payment", ["received", "refunded"])
    .maybeSingle();
  return alias.error?.code === "42703" ? primary : alias;
}
const bookingSelector = z.string().trim().regex(/^(?:[0-9a-f-]{36}|ESC-[A-Z0-9-]{6,48})$/i);
async function bookingAccess(req: NextRequest, body: { key?: unknown; booking?: unknown }, allowDeliveryLink: boolean) {
  if (body.booking !== undefined) {
    const selector = bookingSelector.safeParse(body.booking);
    const session = allowedOrigin(req, true) && await customerSession(req);
    if (!selector.success || !session) return { data: null, error: false, unauthorized: !session };
    const response = await db().rpc("arena_owned_bookings", { p_email: session.email, p_selector: selector.data })
      .select(safeFields).maybeSingle();
    return { ...response, unauthorized: false };
  }
  const key = token.safeParse(body.key);
  if (!key.success) return { data: null, error: false, unauthorized: true };
  return { ...await tracked(key.data, allowDeliveryLink), unauthorized: false };
}
function canPay(booking: {
  payment_required: boolean;
  payment: string;
  status: string;
  upi_state: string | null;
  checkout_expires_at: string | null;
}) {
  return (
    booking.payment_required &&
    booking.payment === "unpaid" &&
    ["pending", "under review"].includes(booking.status) &&
    booking.upi_state !== "submitted" &&
    Boolean(
      booking.checkout_expires_at &&
      Date.parse(booking.checkout_expires_at) > Date.now(),
    )
  );
}

async function bookingSnapshot(req: NextRequest, body: { key?: unknown; booking?: unknown }) {
  const { data: booking, error, unauthorized } = await bookingAccess(req, body, true);
  if (error || !booking)
    return { booking: null, error: Boolean(error), gateway: null, unauthorized };
  // Keep looking up a previous gateway order after offline settlement or cancellation.
  const gateway = await db()
    .from("gateway_orders")
    .select("order_id,state,checkout_checked_at,payable_amount")
    .eq("booking_id", booking.id)
    .eq("purpose", "booking")
    .maybeSingle();
  return { booking, error: Boolean(gateway.error), gateway: gateway.data, unauthorized: false };
}
export async function GET(req: NextRequest) {
  const started = performance.now();
  if (!configured())
    return fail("Live booking is temporarily unavailable.", 503);
  const { searchParams: q } = req.nextUrl;
  if (q.get("action") === "coupon") {
    const input = z
      .object({
        plan: z.string().min(1).max(48),
        code: z
          .string()
          .trim()
          .regex(/^[a-zA-Z0-9-]{3,24}$/),
      })
      .safeParse({ plan: q.get("plan"), code: q.get("code") });
    if (q.getAll("code").length !== 1 || q.has("coupon") || q.has("codes"))
      return fail("Apply one promo code at a time.");
    if (!input.success) return fail("Enter a valid promo code.");
    if (!(await limit(req, "coupon", 25)))
      return fail("Please try again in a few minutes.", 429);
    const { data, error } = await db().rpc("arena_coupon_quote", {
      p_plan: input.data.plan,
      p_code: input.data.code,
    });
    return error
      ? error.code === "22023"
        ? fail(promoError(error.details ?? "invalid"), 409)
        : fail(
            "Promo verification is temporarily unavailable. Try again shortly.",
            503,
          )
      : out(data);
  }
  if (q.get("action") === "time") {
    const input = z
      .object({ start: iso, plan: z.string().min(1).max(48) })
      .safeParse({ start: q.get("start"), plan: q.get("plan") });
    if (!input.success) return fail("Choose a valid start time.");
    if (!(await limit(req, "slots", 180)))
      return fail("Please try again later.", 429);
    const client = db();
    const fast = await readAvailability(client, { p_kind: "time", p_plan: input.data.plan, p_start: input.data.start }, started);
    if (fast) return fast;
    await client.rpc("arena_expire_checkout");
    await client.rpc("arena_expire_extensions");
    const { data, error } = await client.rpc("arena_availability_at", {
      p_plan: input.data.plan,
      p_start: input.data.start,
    });
    if (error) return fail("Could not check this time.", 503);
    const { period: _period, ...slot } = data;
    return out({
      ...slot,
      error: slot.reason ? availabilityMessage(slot.reason, slot) : undefined,
    });
  }
  if (q.get("action") === "slots" || q.get("action") === "days") {
    const calendar = q.get("action") === "days";
    const requested = q.get(calendar ? "first" : "date");
    const input = z
      .object({
        first: day,
        last: day,
        preferred: day.optional(),
        plan: z.string().min(1).max(48),
      })
      .refine(
        (v) =>
          v.last >= v.first &&
          Date.parse(v.last) - Date.parse(v.first) < 90 * 86400000,
      )
      .safeParse({
        first: requested,
        preferred: calendar ? (q.get("preferred") ?? undefined) : undefined,
        last: calendar ? q.get("last") : requested,
        plan: q.get("plan"),
      });
    if (!input.success)
      return fail("Choose a valid calendar range and package.");
    if (!(await limit(req, calendar ? "days" : "slots", calendar ? 60 : 180)))
      return fail("Please try again in a few minutes.", 429);
    const client = db();
    const selected = input.data;
    const fast = await readAvailability(client, {
      p_kind: calendar ? "calendar" : "day", p_plan: selected.plan, p_first: selected.first,
      p_last: selected.last,
      p_preferred: selected.preferred && selected.preferred >= selected.first && selected.preferred <= selected.last
        ? selected.preferred : undefined,
    }, started);
    if (fast) return fast;
    await client.rpc("arena_expire_checkout");
    await client.rpc("arena_expire_extensions");
    const { first, last, plan, preferred } = input.data;
    if (calendar) {
      const [days, next] = await Promise.all([
        client.rpc("arena_availability_calendar", {
          p_first: first,
          p_last: last,
          p_plan: plan,
        }),
        client.rpc("arena_availability_next", {
          p_from:
            preferred && preferred >= first && preferred <= last
              ? preferred
              : first,
          p_plan: plan,
        }),
      ]);
      return days.error || next.error
        ? fail("Could not load available dates.", 503)
        : out({ days: days.data, next: next.data });
    }
    const result = await client.rpc("arena_availability_day", {
      p_day: first,
      p_plan: plan,
    });
    if (result.error) return fail("Could not load available times.", 503);
    const next = result.data.reason
      ? await client.rpc("arena_availability_next", {
          p_from: first,
          p_plan: plan,
        })
      : null;
    return out({ ...result.data, next: next?.data ?? null });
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
      "invoice",
      "ticket pdf",
      "gateway status",
      "booking status",
      "replace checkout",
      "extension status",
    ].includes(action)
  )
    return fail("Unknown action.", 404);
  if (
    !(await limit(
      req,
      action,
      ["gateway status", "extension status", "booking status"].includes(action)
        ? 450
        : action === "track"
          ? 60
          : 8,
    ))
  )
    return fail("Too many requests. Please try again later.", 429);
  const client = db();
  if (action === "book") {
    const input = z
      .object({
        action: z.literal("book"),
        plan: z.string().min(1).max(48),
        start: iso,
        expected: z.number().int().min(0).max(100000000),
        coupon: z
          .string()
          .regex(/^[A-Z0-9-]{3,24}$/)
          .optional(),
        name,
        email,
        phone,
        instagram: z.string().trim().max(50),
        notes: z.string().trim().max(2000),
        eligible: z.literal(true),
        terms: z.literal(true),
        delivery: z.enum(["email", "whatsapp", "both"]).default("email"),
        website: z.literal("").default(""),
      })
      .strict()
      .safeParse(body);
    if (
      body.coupons !== undefined ||
      body.promoCodes !== undefined ||
      (body.coupon !== undefined &&
        (typeof body.coupon !== "string" ||
          !/^[A-Z0-9-]{3,24}$/.test(body.coupon)))
    )
      return fail("Apply one valid promo code per booking.");
    if (!input.success)
      return fail(
        "Check your contact details and confirm the booking conditions.",
      );
    const v = input.data;
    const mode = checkoutMode();
    if (Date.parse(v.start) <= Date.now())
      return fail(availabilityMessage("past"), 409);
    if (v.expected > 0 && mode === "none")
      return fail(
        "Online checkout is unavailable. No booking was made. Try again later or contact Escape.",
        503,
      );
    if (
      v.expected > 0 &&
      mode === "gateway" &&
      Date.parse(v.start) <= Date.now() + 5 * 60000
    )
      return fail(
        "This time is too soon for online payment. Choose a slot more than five minutes away.",
        409,
      );
    const localDay = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Kolkata",
    })
      .format(new Date(v.start))
      .replaceAll("-", "");
    const reference =
      "ESC-" + localDay + "-" + randomBytes(4).toString("hex").toUpperCase();
    const deliveryKey = deliveryTrackingKey(reference);
    const key = deliveryKey ?? randomBytes(32).toString("hex");
    await client.rpc("arena_expire_extensions");
    const { data: created, error } = await client.rpc(
      "arena_book_with_delivery",
      {
        p_plan: v.plan,
        p_start: v.start,
        p_name: v.name,
        p_email: v.email,
        p_phone: v.phone,
        p_payment_required: true,
        p_instagram: v.instagram,
        p_notes: v.notes,
        p_hash: hash(key),
        p_reference: reference,
        p_eligible: v.eligible,
        p_expected: v.expected,
        p_coupon: v.coupon ?? "",
        p_delivery: v.delivery,
        p_automated: true,
      },
    );
    if (error?.code === "22023") return fail(promoError(error.details), 409);
    if (error)
      return error.code === "23P01"
        ? fail(availabilityMessage(error.details), 409)
        : fail(
            "Booking could not be submitted. Please check availability and try again.",
            400,
          );
    const row = Array.isArray(created) ? created[0] : created;
    if (!row) return fail("Could not read the new booking.", 503);
    const booking = Object.fromEntries(
      safeFields.split(",").map((field) => [field, row[field]]),
    );
    let checkout;
    if (row.payment_required && mode === "gateway") {
      const result = await initializeGatewayCheckout({
        purpose: "booking",
        id: row.id,
        amount: row.total,
      });
      if (!result.ok) return fail(result.message, 503);
      checkout = result.checkout;
      booking.checkout_expires_at =
        Date.parse(result.until) < Date.parse(row.starts_at)
          ? result.until
          : row.starts_at;
      booking.payment_provider = "famgateway";
    } else checkout = row.payment_required ? testPaymentInstructions() : null;
    if (row.payment_required && !checkout) {
      await client.rpc("arena_gateway_failed", { p_id: row.id });
      return fail(
        "Online checkout is unavailable. No payment was requested. Please try again.",
        503,
      );
    }
    if (deliveryKey && row.payment === "received")
      after(() => dispatchTicketDeliveries(row.id));
    return out(
      {
        booking,
        key,
        checkout,
        delivery: deliveryKey
          ? deliveryCapabilities()
          : { email: false, whatsapp: false },
      },
      201,
    );
  }
  if (action === "extension status") {
    if (!famGatewayEnabled())
      return fail("Payment verification is unavailable.", 503);
    const key = token.safeParse(body.key);
    if (!key.success) return fail("Invalid private payment link.");
    await client.rpc("arena_expire_extensions");
    const { data: e } = await client
      .from("extension_requests")
      .select("id,booking_id,amount,expires_at,minutes")
      .eq("token_hash", hash(key.data))
      .maybeSingle();
    if (!e) return fail("Extension payment not found.", 404);
    const { data: g } = await client
      .from("gateway_orders")
      .select("order_id,intent,state,payable_amount")
      .eq("extension_id", e.id)
      .maybeSingle();
    if (!g) return fail("Extension payment could not be opened.", 404);
    const { data: b } = await client
      .from("bookings")
      .select("reference")
      .eq("id", e.booking_id)
      .single();
    let state = g.state;
    if (body.poll === true && ["pending", "expired"].includes(state)) {
      try {
        const claim = await client.rpc("arena_claim_checkout_check", {
          p_order: g.order_id,
        });
        if (!claim.error && claim.data === true)
          state = await verifyOrder(g.order_id, "polling");
      } catch {
        return fail("Payment is still being checked.", 503);
      }
    }
    if (state === "pending" && Date.parse(e.expires_at) <= Date.now())
      state = "expired";
    return out({
      state,
      checkedAt: new Date().toISOString(),
      reference: b?.reference,
      amount: e.amount,
      minutes: e.minutes,
      expires: e.expires_at,
      checkout:
        body.statusOnly !== true &&
        body.poll !== true &&
        state === "pending" &&
        checkoutMode() === "gateway"
          ? await gatewayInstructions(g.intent, g.payable_amount ?? e.amount)
          : null,
    });
  }
  if (action === "replace checkout") {
    const key = token.safeParse(body.key);
    if (!key.success || body.confirmed !== true)
      return fail("Confirm this checkout replacement.");
    const { error } = await client.rpc("arena_supersede_checkout", {
      p_hash: hash(key.data),
    });
    return error
      ? fail(
          "This checkout can no longer be replaced. Check its current status before booking again.",
          409,
        )
      : out({ ok: true });
  }
  if (action === "booking status" || action === "gateway status") {
    let snapshot = await bookingSnapshot(req, body);
    if (snapshot.unauthorized) return fail("Use a private booking link or verify your email.", 401);
    if (snapshot.error) return fail("Could not check the booking status.", 503);
    if (!snapshot.booking) return fail("Booking not found.", 404);
    const payable = () => Boolean(snapshot.booking && canPay(snapshot.booking));
    const local = () => {
      const b = snapshot.booking!;
      const stillPayable =
        payable() &&
        (b.payment_provider !== "famgateway" ||
          snapshot.gateway?.state === "pending");
      const state = ["cancelled", "rejected", "expired", "no-show"].includes(
        b.status,
      )
        ? b.status
        : b.payment === "refunded"
          ? "refunded"
          : b.payment === "received"
            ? "verified"
            : snapshot.gateway?.state === "review"
              ? "review"
              : b.payment_required &&
                  b.checkout_expires_at &&
                  !payable() &&
                  b.upi_state !== "submitted"
                ? "expired"
                : (snapshot.gateway?.state ?? "pending");
      return out({
        booking: {
          ...b,
          paid_amount:
            b.payment === "received" &&
            b.payment_provider === "famgateway" &&
            snapshot.gateway?.state === "verified"
              ? (snapshot.gateway.payable_amount ?? b.total)
              : b.total,
        },
        state,
        acceptingPayment: stillPayable,
        gatewayState: snapshot.gateway?.state ?? null,
        checkedAt: new Date().toISOString(),
        providerChecked: snapshot.gateway?.checkout_checked_at ?? null,
      });
    };
    if (
      action === "gateway status" &&
      body.checkProvider === true &&
      payable() &&
      snapshot.gateway?.state === "pending" &&
      famGatewayEnabled()
    ) {
      const order = snapshot.gateway.order_id;
      const claim = await client.rpc("arena_claim_checkout_check", {
        p_order: order,
      });
      if (!claim.error && claim.data === true) {
        try {
          if ((await verifyOrder(order, "polling")) === "verified") {
            const id = snapshot.booking.id;
            after(() => dispatchTicketDeliveries(id));
          }
        } catch {
          // Local booking state stays available during a provider outage.
        }
        const current = await bookingSnapshot(req, body);
        if (current.booking && !current.error) snapshot = current;
      }
    }
    return local();
  }
  if (action === "payment" || action === "giveaway") {
    const key = token.safeParse(body.key);
    let paymentHash = key.success ? hash(key.data) : null;
    if (action === "payment" && body.booking !== undefined) {
      const { data } = await bookingAccess(req, body, false);
      if (!data) return fail("Booking not found.", 404);
      const session = await customerSession(req);
      if (!session) return fail("Verify your email again.", 401);
      const { data: row } = await client.rpc("arena_owned_bookings", { p_email: session.email, p_selector: data.id }).select("tracking_hash").maybeSingle();
      paymentHash = row?.tracking_hash ?? null;
    }
    if (action === "payment") {
      if (!paymentHash) return fail("Use your private booking link to continue.");
      const reference = z
        .string()
        .trim()
        .regex(/^\d{12}$/)
        .safeParse(body.reference);
      if (!reference.success)
        return fail("Enter the 12-digit UPI reference (UTR).");
      const { error } = await client.rpc("arena_submit_upi", {
        p_hash: paymentHash,
        p_reference: reference.data,
      });
      return error
        ? fail(
            "This payment can no longer be submitted. Check your booking status and contact Escape if you already paid.",
            409,
          )
        : out({ ok: true });
    }
    if (!key.success) return fail("Use your private booking link to continue.");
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
  if (
    action === "track" ||
    action === "change" ||
    action === "invoice" ||
    action === "ticket pdf"
  ) {
    if (action === "track" && token.safeParse(body.key).success) await client.rpc("arena_expire_checkout");
    const { data, error, unauthorized } = await bookingAccess(req, body, action !== "change");
    if (unauthorized) return fail("Use a private tracking link or verify your email.", 401);
    if (error) return fail("Could not load this booking.", 503);
    if (!data) return fail("Booking not found.", 404);
    if (action === "change") {
      const change = z
        .object({
          kind: z.enum(["cancellation", "rescheduling", "delivery"]),
          message: detail,
        })
        .safeParse(body);
      if (
        !change.success ||
        (change.data.kind === "delivery"
          ? body.booking === undefined || data.payment !== "received" ||
            !["confirmed", "ready", "rescheduled", "started"].includes(data.status)
          : ![
          "pending",
          "under review",
          "confirmed",
          "ready",
          "rescheduled",
        ].includes(data.status))
      )
        return fail("This booking cannot accept that request.");
      const { error: e } = await client.from("inbox").insert({
        kind: change.data.kind,
        ...(change.data.kind === "delivery" ? { kind: "contact", name: data.name } : {}),
        message: change.data.message,
        booking_id: data.id,
      });
      if (e) return fail("Could not save your request.", 503);
      await client.from("notifications").insert({
        message: change.data.kind + " requested for " + data.reference,
      });
      return out({ ok: true });
    }
    const { data: purchase } =
      data.payment === "received" || data.payment === "refunded"
        ? await client
            .from("gaming_tickets")
            .select("invoice_number,code,issued_at,expires_at,redeemed_at")
            .eq("booking_id", data.id)
            .maybeSingle()
        : { data: null };
    const ticket = purchase as Ticket | null;
    if (action === "invoice" || action === "ticket pdf") {
      if (!ticket)
        return fail(
          "Documents are available after the booking is confirmed.",
          404,
        );
      if (action === "ticket pdf") {
        if (!admissionAvailable(data, ticket))
          return fail("This ticket is no longer available for check-in.", 409);
        const pdf = await admissionPdf(data, ticket);
        return new Response(new Uint8Array(pdf).buffer, {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition":
              'attachment; filename="' + data.reference + '-ticket.pdf"',
            "Cache-Control": "no-store",
          },
        });
      }
      const { data: contact } = await client
        .from("bookings")
        .select("email,phone,upi_reference,coupon_id")
        .eq("id", data.id)
        .single();
      const ledger = await receiptLedger(client, data.id);
      if (ledger.error) return fail("Could not load the invoice payments.", 503);
      const { settings } = await content();
      const pdf = await invoicePdf({ ...data, ...contact }, ticket, ledger.data ?? [], settings);
      return new Response(new Uint8Array(pdf).buffer, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition":
            'attachment; filename="' + ticket.invoice_number + '.pdf"',
          "Cache-Control": "no-store",
        },
      });
    }
    const ticketStatus = !ticket
      ? null
      : data.payment === "refunded" ||
          ["cancelled", "rejected", "no-show"].includes(data.status)
        ? "cancelled"
        : ticket.redeemed_at
          ? "redeemed"
          : Date.parse(ticket.expires_at) <= Date.now() ||
              Date.parse(data.ends_at) <= Date.now() ||
              data.status === "expired"
            ? "expired"
            : "available";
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
    const payable = canPay(data);
    const { data: gateway } = await client
      .from("gateway_orders")
      .select("intent,state,payable_amount")
      .eq("booking_id", data.id)
      .eq("purpose", "booking")
      .maybeSingle();
    const channels = deliveryCapabilities();
    const { data: deliveryRows } = ticket
      ? await client
          .from("ticket_deliveries")
          .select("channel,state,next_attempt_at")
          .eq("booking_id", data.id)
      : { data: null };
    const canDeliver = (channel: "email" | "whatsapp") =>
      (deliveryRows ?? []).some(
        (row) =>
          row.channel === channel &&
          (row.state === "sent" ||
            (channels[channel] &&
              (row.state === "pending" ||
                (row.state === "sending" &&
                  (channel === "email" ||
                    Date.parse(row.next_attempt_at) > Date.now()))))),
      );
    const { payment } = data;
    const finance = body.booking !== undefined && ["received", "refunded"].includes(payment)
      ? await receiptLedger(client, data.id) : null;
    return out({
      booking: finance?.data
        ? { ...data, paid_amount: summarizePayment(data, finance.data).received }
        : data,
      ticket: ticket
        ? {
            invoice: ticket.invoice_number,
            expires: ticket.expires_at,
            state: ticketStatus,
            ...(ticketStatus === "available"
              ? {
                  qr: await ticketQR(ticket.code),
                  barcode: await ticketBarcode(ticket.code),
                }
              : { qr: null, barcode: null }),
          }
        : null,
      gatewayState: gateway?.state ?? null,
      delivery: {
        email: canDeliver("email"),
        whatsapp: canDeliver("whatsapp"),
      },
      checkout:
        payable && gateway?.state === "pending" && checkoutMode() === "gateway"
          ? await gatewayInstructions(
              gateway.intent,
              gateway.payable_amount ?? data.total,
            )
          : payable && data.payment_provider !== "famgateway"
            ? testPaymentInstructions()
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
