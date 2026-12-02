import { readAvailability } from "../../../lib/availability-read";
import { contactRequired } from "../../../lib/booking-promo";
import { availabilityMessage } from "../../../lib/availability";
import { phone } from "../../../lib/customer-details";
import { recordOperation } from "../../../lib/operation-diagnostics";
import { revalidateTag } from "next/cache";
import { randomUUID, createHash, randomBytes } from "node:crypto";
import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { admin, authClient, sessionCookie } from "../../../lib/admin";
import { content, db, configured, localMode } from "../../../lib/db";
import { localSignIn } from "../../../lib/local-data";
import {
  checkGatewayStatus,
  checkoutDiagnostics,
  famGatewayAcceptingPayments,
  safeGatewaySettings,
  famGatewayEnabled,
  verifyOrder,
  verifyOrphanOrder,
} from "../../../lib/famgateway";
import { initializeGatewayCheckout } from "../../../lib/checkout";
import { orderId } from "../../../lib/famgateway-protocol";
import { pushPublicKey, trustedPushEndpoint } from "../../../lib/alerts";
import { allowedOrigin } from "../../../lib/request-origin";
import {
  admissionAvailable,
  admissionPdf,
  invoicePdf,
  ticketBarcode,
} from "../../../lib/tickets";
import { ticketScanCode } from "../../../lib/ticket-barcode";
import {
  deliveryCapabilities,
  deliverySettings,
  deliveryProviderCheck,
  deliveryTrackingKey,
  dispatchTicketDeliveries,
} from "../../../lib/ticket-delivery";
import {
  isSchemaError,
  logAdminRead,
  readAdminDatasets,
} from "../../../lib/admin-data";
export const dynamic = "force-dynamic";
const out = (data: unknown, status = 200) =>
  NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
const fail = (error: string, status = 400) => out({ error }, status);
const uuid = z.string().uuid(),
  iso = z.string().datetime({ offset: true }),
  date = z.string().date();
const text = (max = 200) => z.string().trim().min(1).max(max);
const price = z.number().int().min(0).max(100000000);
const minute = z.number().int().min(0).max(1440);
const toggles = z
  .object({
    start: date,
    end: date,
    open: minute,
    close: minute,
    paused: z.boolean(),
    overnight: z.boolean().optional(),
    rental: z
      .object({
        start: date,
        end: date,
        pickupOpen: minute,
        pickupClose: minute,
        returnOpen: minute,
        returnClose: minute,
      })
      .refine(
        (s) =>
          s.start <= s.end &&
          s.pickupOpen < s.pickupClose &&
          s.returnOpen < s.returnClose,
      )
      .nullable()
      .optional(),
    paymentHoldMinutes: z.number().int().min(1).max(60).optional(),
    ticketValidityDays: z.number().int().min(1).max(10).optional(),
    maintenance: z.boolean().optional(),
    maxAdvance: z.number().int().min(0).max(730).nullable().optional(),
    heroImage: z
      .string()
      .refine((v) => image.safeParse(v).success)
      .optional(),
    pc: z.boolean(),
    ps5: z.boolean(),
    buffer: z.number().int().min(0).max(120),
    closed: z.array(date).max(365),
    instagram: z
      .string()
      .regex(/^https:\/\/(www\.)?instagram\.com\/[a-zA-Z0-9_./]+$/),
    location: text(300),
    contactPhone: z
      .string()
      .regex(/^\+91[6-9]\d{9}$/)
      .optional(),
    headline: text(120),
    announcement: text(150),
    overrides: z
      .record(
        date,
        z
          .object({ open: minute, close: minute })
          .refine((s) => s.open < s.close),
      )
      .optional(),
  })
  .refine((s) => s.start <= s.end && s.open < s.close);
const localPath = z.string().regex(/^\/(?!\/)[a-zA-Z0-9?&=._#%/-]*$/);
const image = z
  .string()
  .refine(
    (v) =>
      localPath.safeParse(v).success ||
      (v.startsWith(
        (process.env.SUPABASE_URL || "invalid") +
          "/storage/v1/object/public/arena-banners/",
      ) &&
        /^https?:\/\//.test(v)),
  );
const siteSchema = z.object({
  settings: toggles.optional(),
  slideshow: z.object({
    autoplay: z.boolean(),
    seconds: z.number().min(3).max(30),
    transitionMs: z.number().int().min(150).max(1500),
    transition: z.enum(["fade", "slide", "none"]),
    progress: z.boolean(),
    arrows: z.boolean(),
    indicators: z.boolean(),
    loop: z.boolean(),
    home: z.boolean(),
    offers: z.boolean(),
  }).optional(),
  offers: z
    .array(
      z.object({
        title: text(),
        text: text(500),
        image,
        mobile: image.optional(),
        button: text(100),
        href: localPath,
        active: z.boolean(),
        start: iso.optional(),
        end: iso.optional(),
        seconds: z.number().min(3).max(30).optional(),
        home: z.boolean().optional(),
        offers: z.boolean().optional(),
        featured: z.boolean().optional(),
        archived: z.boolean().optional(),
      }).refine((row) => !row.start || !row.end || Date.parse(row.start) < Date.parse(row.end), "End must be after start."),

    )
    .max(40)
    .refine((rows) => rows.filter((row) => row.featured).length <= 1, "Choose one default slide.")
    .optional(),
  events: z
    .array(
      z.object({
        title: text(),
        text: text(2000),
        date: date.optional(),
        href: localPath,
        image: image.optional(),
        start: text().optional(),
        end: text().optional(),
        eligibility: text(2000).optional(),
        rules: text(3000).optional(),
        participants: z.number().int().positive().optional(),
        registration: z.boolean().optional(),
        prize: text(1000).optional(),
      }),
    )
    .max(80)
    .optional(),
  faq: z
    .array(z.tuple([text(), text(3000)]))
    .max(50)
    .optional(),
  policies: z
    .record(
      z.enum([
        "booking",
        "terms",
        "cancellation",
        "privacy",
        "giveaway",
        "refund",
      ]),
      text(8000),
    )
    .optional(),
  giveaway: z
    .object({
      enabled: z.boolean(),
      permissions: z.boolean(),
      opens: iso,
      closes: iso,
      rules: text(8000),
      prize: text(2000),
      announcement: z.string().max(300),
    })
    .refine(
      (v) =>
        Date.parse(v.opens) < Date.parse(v.closes) &&
        (!v.enabled || v.permissions),
    )
    .optional(),
});
const bookingFields =
  "id,reference,name,email,instagram,plan_id,plan_name,platform,minutes,base_price,discount,additional_charges,total,starts_at,ends_at,status,payment,phone,payment_required,payment_provider,checkout_expires_at,upi_reference,upi_state,notes,internal_notes,created_at,session_start,session_end,session_paused_at,booking_mode,rental_collected_at,rental_returned_at";
const gatewayFields =
  "order_id,booking_id,amount,state,created_at,expires_at,transaction_ref,verified_at,review_reason,review_resolution,method,purpose";

let lastSuccessfulHealthCheck: string | null = null;
let healthRequest: { at: number; result: Promise<unknown> } | undefined;
export async function GET(req: NextRequest) {
  const started = performance.now();
  const user = await admin();
  if (!user) return fail("Sign in required.", 401);
  const client = db();
  if (req.nextUrl.searchParams.has("health")) {
    if (!healthRequest || Date.now() - healthRequest.at > 45000) {
      healthRequest = {
        at: Date.now(),
        result: (async () => {
          const start = performance.now();
          const metricsRequest = client
            .rpc("arena_infrastructure_health")
            .then((result) => ({
              ...result,
              responseMs: Math.round(performance.now() - start),
            }));
          const [metrics, monitoring] = await Promise.all([
            metricsRequest,
            client.rpc("arena_monitoring_summary"),
          ]);
          if (metrics.error)
            logAdminRead("infrastructure health", metrics.error.code);
          else lastSuccessfulHealthCheck = new Date().toISOString();
          if (monitoring.error)
            logAdminRead("monitoring evidence", monitoring.error.code);
          const gateway = safeGatewaySettings();
          let reachable: boolean | null = null;
          if (gateway.configured) {
            try {
              const probe = await fetch("https://famgateway.in/status.php", {
                signal: AbortSignal.timeout(3300),
                redirect: "error",
                cache: "no-store",
              });
              reachable = probe.ok;
              void probe.body?.cancel().catch(() => {});
            } catch {
              reachable = false;
            }
          }
          const sha = process.env.VERCEL_GIT_COMMIT_SHA;
          return {
            metrics: metrics.error ? null : metrics.data,
            monitoring: monitoring.error ? null : monitoring.data,
            checkedAt: new Date().toISOString(),
            lastSuccessfulCheck: lastSuccessfulHealthCheck,
            responseMs: metrics.responseMs,
            version:
              sha && /^[a-f0-9]{7,64}$/i.test(sha) ? sha.slice(0, 8) : null,
            gateway: {
              configured: gateway.configured,
              liveEnabled: gateway.liveEnabled,
              reachable,
            },
            schedulerConfigured: Boolean(process.env.CRON_SECRET),
            delivery: deliveryCapabilities(),
          };
        })(),
      };
    }
    return out(await healthRequest.result);
  }
  if (req.nextUrl.searchParams.has("operations")) {
    const { data, error } = await client.from("arena_operations").select("*");
    return out({
      operations: data ?? [],
      available: !error,
      delivery: deliverySettings(),
    });
  }
  if (req.nextUrl.searchParams.has("manualSlots")) {
    const q = req.nextUrl.searchParams;
    const input = z
      .object({
        plan: text(48),
        day: date.optional(),
        time: z
          .string()
          .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
          .optional(),
        minutes: z.coerce.number().int().min(1).max(1440).optional(),
        override: z.literal("true").optional(),
      })
      .safeParse({
        plan: q.get("plan"),
        day: q.get("day") ?? undefined,
        time: q.get("time") ?? undefined,
        minutes: q.get("minutes") ?? undefined,
        override: q.get("override") ?? undefined,
      });
    if (!input.success)
      return fail("Choose a valid package, time and duration.");
    const { plan, day, time, minutes, override } = input.data;
    const fast = await readAvailability(client, {
      p_kind: !day ? "next" : time ? "manual-time" : "manual",
      p_plan: plan, p_first: day, p_minutes: minutes,
      p_start: day && time ? day + "T" + time + ":00+05:30" : undefined,
      p_override: override === "true",
    }, started);
    if (fast) return fast;
    const cleanup = await client.rpc("arena_expire_checkout");
    if (cleanup.error) return fail("Could not refresh live reservations.", 503);
    await client.rpc("arena_expire_extensions");
    const args = { p_plan: plan, p_minutes: minutes ?? null };
    const nextFrom = (from: string) =>
      client.rpc("arena_availability_next", { ...args, p_from: from });
    const today = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "Asia/Kolkata",
    }).format(new Date());
    if (!day) {
      const next = await nextFrom(today);
      return next.error
        ? fail("Could not read availability.", 503)
        : out({ next: next.data });
    }
    const result = time
      ? await client.rpc("arena_availability_at", {
          ...args,
          p_start: day + "T" + time + ":00+05:30",
          p_override: override === "true",
        })
      : await client.rpc("arena_availability_day", { ...args, p_day: day });
    if (result.error)
      return fail("Could not read availability. Check Migration 15.", 503);
    const suggestion = result.data.reason ? await nextFrom(day) : null;
    const next =
      result.data.reason === "outside_period" &&
      !suggestion?.data &&
      day > today
        ? await nextFrom(today)
        : suggestion;
    if (time) {
      const { period: _period, ...slot } = result.data;
      return out({
        ...slot,
        next: next?.data ?? null,
        slots: slot.state === "available" ? [slot] : [],
      });
    }
    return out({ ...result.data, next: next?.data ?? null });
  }
  const requestedBooking = req.nextUrl.searchParams.get("booking");
  if (requestedBooking) {
    const parsed = uuid.safeParse(requestedBooking);
    if (!parsed.success) return fail("Invalid booking reference.", 400);
    const id = parsed.data;
    const { data: booking, error } = await client
      .from("bookings")
      .select(bookingFields)
      .eq("id", id)
      .maybeSingle();
    if (error) {
      logAdminRead("booking detail", error.code);
      return fail("Could not read booking details.", 503);
    }
    if (!booking) return fail("Booking not found.", 404);
    const details = await client
      .from("bookings")
      .select("offline_method,delivery_preference")
      .eq("id", id)
      .maybeSingle();
    const actualMethod = details.data?.offline_method ?? null;
    const privateKey = deliveryTrackingKey(booking.reference);
    const matching =
      privateKey &&
      (
        await client
          .from("bookings")
          .select("id")
          .eq("id", id)
          .or(
            ["tracking_hash", "delivery_tracking_hash"]
              .map(
                (column) =>
                  column +
                  ".eq." +
                  createHash("sha256").update(privateKey).digest("hex"),
              )
              .join(","),
          )
          .maybeSingle()
      ).data;
    const tracking = matching ? "/track#" + privateKey : null;
    const document = req.nextUrl.searchParams.get("document");
    if (
      document === "invoice" ||
      document === "ticket" ||
      document === "ticket-pdf"
    ) {
      const { data: ticket, error: ticketError } = await client
        .from("gaming_tickets")
        .select("invoice_number,code,issued_at,expires_at,redeemed_at")
        .eq("booking_id", id)
        .maybeSingle();
      if (ticketError) {
        logAdminRead("booking ticket", ticketError.code);
        return fail("Ticket data is temporarily unavailable.", 503);
      }
      if (!ticket || !["received", "refunded"].includes(booking.payment))
        return fail("An invoice is available after payment is verified.", 404);
      if (document === "ticket" || document === "ticket-pdf") {
        if (!admissionAvailable(booking, ticket))
          return fail("This ticket is no longer available for check-in.", 409);
        if (document === "ticket-pdf") {
          const pdf = await admissionPdf(booking, ticket);
          return new Response(new Uint8Array(pdf).buffer, {
            headers: {
              "Content-Type": "application/pdf",
              "Content-Disposition":
                'attachment; filename="' + booking.reference + '-ticket.pdf"',
              "Cache-Control": "no-store",
            },
          });
        }
        return out({
          barcode: await ticketBarcode(ticket.code),
          expires: ticket.expires_at,
        });
      }
      const orders = await client
        .from("gateway_orders")
        .select("amount,payable_amount")
        .eq("booking_id", id)
        .eq("state", "verified");
      if (orders.error) {
        logAdminRead("invoice payments", orders.error.code);
        return fail("Invoice payments are temporarily unavailable.", 503);
      }
      const adjustment = (orders.data ?? []).reduce(
        (sum, order) =>
          sum + (order.payable_amount ?? order.amount) - order.amount,
        0,
      );
      const business = (await content()).settings;
      const pdf = await invoicePdf(
        { ...booking, offline_method: actualMethod },
        ticket,
        adjustment,
        business,
      );
      return new Response(new Uint8Array(pdf).buffer, {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition":
            'attachment; filename="' + ticket.invoice_number + '.pdf"',
          "Cache-Control": "no-store",
        },
      });
    }
    const { datasets, unavailable } = await readAdminDatasets({
      history: client
        .from("booking_status_history")
        .select("id,status,created_at")
        .eq("booking_id", id)
        .order("id", { ascending: false })
        .limit(30),
      gatewayOrders: client
        .from("gateway_orders")
        .select("order_id,state,transaction_ref,method,purpose,review_reason")
        .eq("booking_id", id)
        .limit(20),
      ledger: client
        .from("payments")
        .select("id,amount,created_at")
        .eq("booking_id", id)
        .order("created_at", { ascending: false })
        .limit(20),
      activity: client
        .from("audit_logs")
        .select("id,action,created_at")
        .eq("target", booking.reference)
        .order("created_at", { ascending: false })
        .limit(20),
      deliveries: client
        .from("ticket_deliveries")
        .select(
          "channel,state,attempts,last_attempt_at,sent_at,failure_reason,provider_http_status,first_attempt_at",
        )
        .eq("booking_id", id),
      notesActivity: client
        .from("audit_logs")
        .select("id,action,created_at")
        .eq("target", id)
        .order("created_at", { ascending: false })
        .limit(20),
      ticket: client
        .from("gaming_tickets")
        .select("invoice_number,expires_at,redeemed_at")
        .eq("booking_id", id)
        .limit(1),
    });
    return out({
      ...datasets,
      unavailable,
      tracking,
      actualMethod,
      total: booking.total,
      payment: booking.payment,
      deliveryCapabilities: deliveryCapabilities(),
      deliveryPreference: details.data?.delivery_preference,
    });
  }
  const compatibility: string[] = [];
  async function bookings() {
    const select = (fields: string) =>
      client
        .from("bookings")
        .select(fields)
        .order("starts_at", { ascending: false });
    const current = await select(
      bookingFields + ",archived_at,delivery_preference,offline_method",
    );
    if (!isSchemaError(current.error?.code)) return current;
    logAdminRead("bookings archive and delivery fields", current.error?.code);
    compatibility.push("bookingArchive");
    return select(bookingFields);
  }
  async function gateway() {
    const select = (fields: string) =>
      client
        .from("gateway_orders")
        .select(fields)
        .order("created_at", { ascending: false });
    const current = await select(gatewayFields + ",payable_amount");
    if (!isSchemaError(current.error?.code)) return current;
    logAdminRead("gateway payable amount", current.error?.code);
    compatibility.push("gatewayAmounts");
    return select(gatewayFields);
  }
  const maintenance = Promise.allSettled(
    ["arena_session_tick", "arena_expire_extensions"].map(async (rpc) => {
      const { error } = await client.rpc(rpc);
      if (error) logAdminRead(rpc, error.code);
    }),
  );
  const queries = {
    coupons: client.rpc("arena_coupon_catalog"),
    gateway: gateway(),
    tickets: client
      .from("gaming_tickets")
      .select("booking_id,expires_at,redeemed_at"),
    bookings: bookings(),
    reservations: client
      .from("resource_reservations")
      .select("*")
      .order("period"),
    packages: client.from("gaming_packages").select("*").order("minutes"),
    customers: client.from("customers").select("*").order("name"),
    inbox: client
      .from("inbox")
      .select("*")
      .order("created_at", { ascending: false }),
    expenses: client
      .from("expenses")
      .select("*")
      .order("date", { ascending: false }),
    payments: client
      .from("payments")
      .select("*")
      .order("created_at", { ascending: false }),
    notifications: client
      .from("notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
    audit: client
      .from("audit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100),
    entries: client
      .from("giveaway_entries")
      .select("*")
      .order("created_at", { ascending: false }),
    draws: client
      .from("giveaway_draws")
      .select("*")
      .order("created_at", { ascending: false }),
    site: client.from("website_settings").select("value").eq("id", 1).single(),
  };
  const diagnostics = checkoutDiagnostics().catch(() => {
    logAdminRead("checkout diagnostics");
    return { available: false, latest: null, open: [] };
  });
  const { datasets, unavailable } = await readAdminDatasets(queries);
  await maintenance;
  return out({
    ...datasets,
    unavailable,
    compatibility,
    pushKey: pushPublicKey(),
    paymentGateway: { ...safeGatewaySettings(), checkout: await diagnostics },
  });
}
export async function POST(req: NextRequest) {
  if (!configured() || (!localMode() && !process.env.SUPABASE_ANON_KEY))
    return fail("Configure Supabase to enable admin access.", 503);
  if (!allowedOrigin(req, true)) return fail("Invalid origin.", 403);
  const client = db();
  if (req.headers.get("content-type")?.startsWith("multipart/form-data")) {
    const user = await admin();
    if (!user) return fail("Sign in required.", 401);
    if (Number(req.headers.get("content-length")) > 4300000)
      return fail("Maximum upload size is 4 MB.", 413);
    const f = (await req.formData()).get("image");
    if (!(f instanceof File) || f.size > 4194304)
      return fail("Choose an image under 4 MB.");
    const mime: Record<string, string> = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/avif": "avif",
    };
    const bytes = Buffer.from(await f.arrayBuffer());
    const signature =
      f.type === "image/jpeg"
        ? bytes.subarray(0, 3).toString("hex") === "ffd8ff"
        : f.type === "image/png"
          ? bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a"
          : f.type === "image/webp"
            ? bytes.toString("ascii", 0, 4) === "RIFF" &&
              bytes.toString("ascii", 8, 12) === "WEBP"
            : bytes.toString("ascii", 4, 12) === "ftypavif";
    if (!mime[f.type] || !signature)
      return fail("Upload a valid JPEG, PNG, WebP or AVIF.");
    const path = randomUUID() + "." + mime[f.type];
    const bucket = client.storage.from("arena-banners");
    const { error } = await bucket.upload(path, bytes, { contentType: f.type });
    if (error) return fail("Upload failed.", 503);
    await client
      .from("audit_logs")
      .insert({ actor: user.id, action: "upload", target: path });
    return out({ url: bucket.getPublicUrl(path).data.publicUrl });
  }
  let body;
  try {
    const raw = await req.text();
    if (raw.length > 250000) return fail("Request is too large.", 413);
    body = JSON.parse(raw);
  } catch {
    return fail("Invalid request.");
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
      secure:
        process.env.NODE_ENV === "production" &&
        req.nextUrl.protocol === "https:",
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
  const user = await admin();
  if (!user) return fail("Sign in required.", 401);
  let result: { error: { code?: string } | null };
  let target = "";
  switch (body?.action) {
    case "check payment gateway": {
      const { data, error } = await client.rpc("consume_limit", {
        p_key: createHash("sha256")
          .update("gateway-diagnostics:" + user.id)
          .digest("hex"),
        p_max: 12,
      });
      if (error || data !== true)
        return fail("Please wait before checking the gateway again.", 429);
      const [status, checkout] = await Promise.all([
        checkGatewayStatus(),
        checkoutDiagnostics(),
      ]);
      return out({ ...status, checkout });
    }
    case "resolve reconciliation": {
      const p = z
        .object({ order: orderId, note: z.string().trim().min(5).max(500) })
        .safeParse(body);
      if (!p.success) return fail("Add a reconciliation note.");
      const { data, error } = await client
        .from("gateway_orders")
        .select("state")
        .eq("order_id", p.data.order)
        .maybeSingle();
      if (error || data?.state !== "review")
        return fail("This order is not under review.", 409);
      result = await client
        .from("gateway_orders")
        .update({ review_resolution: p.data.note })
        .eq("order_id", p.data.order)
        .eq("state", "review");
      target = p.data.order;
      break;
    }
    case "publish winner": {
      const p = z
        .object({ id: uuid, message: z.string().trim().min(3).max(300) })
        .safeParse(body);
      if (!p.success) return fail("Enter the public winner announcement.");
      const { error } = await client.rpc("arena_publish_winner", {
        p_id: p.data.id,
        p_message: p.data.message,
        p_actor: user.id,
      });
      return error
        ? fail("Issue the prize ticket before publishing.", 409)
        : out({ ok: true });
    }
    case "subscribe alerts": {
      if (!pushPublicKey())
        return fail("Background notifications are not configured.", 503);
      const p = z
        .object({
          endpoint: z.string().max(1200).refine(trustedPushEndpoint),
          keys: z.object({
            auth: z.string().regex(/^[a-zA-Z0-9_-]{20,70}$/),
            p256dh: z.string().regex(/^[a-zA-Z0-9_-]{40,150}$/),
          }),
        })
        .safeParse(body.subscription);
      if (!p.success)
        return fail("This browser push subscription is unsupported.");
      const id = createHash("sha256").update(p.data.endpoint).digest("hex");
      const { error } = await client
        .from("push_subscriptions")
        .upsert({ id, owner_id: user.id, payload: p.data });
      return error
        ? fail("Could not save push notifications.", 503)
        : out({ ok: true });
    }
    case "reissue ticket": {
      const id = uuid.safeParse(body.id);
      if (!id.success) return fail("Select a booking.");
      const { error } = await client.rpc("arena_reissue_ticket", {
        p_id: id.data,
        p_actor: user.id,
      });
      return error
        ? fail(
            "Only an expired, unredeemed ticket on a valid booking can be reissued.",
            409,
          )
        : out({ ok: true });
    }
    case "offer extension": {
      const input = z.object({ id: uuid, plan: text(48) }).safeParse(body);
      if (!input.success || !famGatewayAcceptingPayments())
        return fail(
          "Live FamGateway payments must be enabled before creating paid extensions.",
        );
      const key = randomBytes(32).toString("hex");
      const { data: e, error } = await client.rpc("arena_offer_extension", {
        p_id: input.data.id,
        p_plan: input.data.plan,
        p_hash: createHash("sha256").update(key).digest("hex"),
        p_actor: user.id,
      });
      if (error || !e)
        return fail(
          "This extension conflicts with availability or the session ends too soon.",
          409,
        );
      const checkout = await initializeGatewayCheckout({
        purpose: "extension",
        id: e.id,
        amount: e.amount,
      });
      return checkout.ok
        ? out({ tracking: "/pay-extension#" + key })
        : fail(checkout.message, 503);
    }
    case "manage coupon": {
      const p = z
        .object({
          id: z.string().regex(/^[A-Z0-9-]{3,24}$/),
          transition: z.enum([
            "activate",
            "deactivate",
            "archive",
            "restore",
            "delete",
          ]),
          confirmed: z.literal(true),
        })
        .safeParse(body);
      if (!p.success) return fail("Choose and confirm a promo action.");
      const { error } = await client.rpc("arena_manage_coupon", {
        p_code: p.data.id,
        p_action: p.data.transition,
        p_actor: user.id,
      });
      if (error?.code === "P1601")
        return fail(
          "This promo is referenced by booking history. Archive it instead.",
          409,
        );
      if (error?.code === "P1602")
        return fail(
          "Restore this promo or change its expiry before activating it.",
          409,
        );
      return error
        ? fail("Could not change this promo code.", 409)
        : out({ ok: true });
    }
    case "coupon": {
      const p = z
        .object({
          id: z.string().regex(/^[A-Z0-9-]{3,24}$/),
          kind: z.enum(["fixed", "percent"]),
          value: z.number().int().min(1).max(100000000),
          active: z.boolean(),
          expires_at: iso.nullable(),
          max_uses: z.number().int().positive().nullable(),
          plan_id: text(48).nullable(),
          minimum: price,
        })
        .refine((v) => v.kind === "fixed" || v.value <= 100)
        .safeParse(body.value);
      if (!p.success) return fail("Enter valid promotion rules.");
      result = await client.from("coupons").upsert(p.data);
      target = p.data.id;
      break;
    }
    case "check unlinked gateway order": {
      const p = z.object({ order: orderId }).safeParse(body);
      if (!p.success || !famGatewayEnabled())
        return fail("Invalid FamGateway order.");
      const limit = await client.rpc("consume_limit", {
        p_key: createHash("sha256")
          .update("gateway-unlinked:" + user.id)
          .digest("hex"),
        p_max: 12,
      });
      if (limit.error || limit.data !== true)
        return fail("Please wait before checking again.", 429);
      try {
        const state = await verifyOrphanOrder(p.data.order);
        if (!state) return fail("Unlinked order not found.", 404);
        return out({ state, checkout: await checkoutDiagnostics() });
      } catch {
        return fail(
          "Gateway verification is unavailable. Try again later.",
          503,
        );
      }
    }
    case "reconcile": {
      const p = z.object({ order: orderId }).safeParse(body);
      if (!p.success || !famGatewayEnabled())
        return fail("No active gateway integration for this order.");
      try {
        return out({ state: await verifyOrder(p.data.order, "staff check") });
      } catch {
        return fail(
          "Gateway verification is unavailable. Try again later.",
          503,
        );
      }
    }
    case "archive bookings": {
      const input = z
        .object({
          ids: z.array(uuid).min(1).max(50),
          archive: z.boolean(),
          confirmed: z.literal(true),
        })
        .safeParse(body);
      if (!input.success)
        return fail("Confirm which bookings to archive or restore.");
      const { data, error } = await client.rpc("arena_archive_bookings", {
        p_ids: input.data.ids,
        p_archive: input.data.archive,
        p_actor: user.id,
      });
      return error
        ? fail(
            "Only closed, unpaid bookings without payment activity can be archived. Refresh your selection.",
            409,
          )
        : out({ count: data });
    }
    case "cancel unpaid bookings": {
      const p = z
        .object({
          ids: z.array(uuid).min(1).max(50),
          confirmed: z.literal(true),
        })
        .safeParse(body);
      if (!p.success) return fail("Confirm which unpaid bookings to cancel.");
      const { data, error } = await client.rpc("arena_cancel_unpaid_report", {
        p_ids: p.data.ids,
        p_actor: user.id,
      });
      if (error) {
        logAdminRead("bulk cancellation", error.code);
        return fail(
          isSchemaError(error.code)
            ? "Apply the front desk migration to use bulk cancellation."
            : "Only pending unpaid bookings without payment activity can be cancelled in bulk.",
          409,
        );
      }
      if (data.issues?.length)
        return fail(
          data.issues
            .map(
              (item: { reference?: string; reason: string }) =>
                (item.reference ?? "Selection") + " — " + item.reason,
            )
            .join(" · "),
          409,
        );
      return out(data);
    }
    case "ticket": {
      const p = z
        .object({
          code: z.string().trim().min(4).max(80),
          redeem: z.boolean(),
          override: z
            .enum(["too_early", "too_late", "outside_schedule"])
            .optional(),
          overrideReason: z.string().trim().min(5).max(240).optional(),
        })
        .safeParse(body);
      if (
        !p.success ||
        (p.data.override && (!p.data.redeem || !p.data.overrideReason))
      )
        return fail("Enter a reason to confirm an out-of-time check-in.");
      const code = ticketScanCode(p.data.code);
      if (!code) return fail("This barcode could not be read.");
      const input = {
        p_code: code,
        p_redeem: p.data.redeem,
        p_override: p.data.override ?? null,
        p_actor: user.id,
      };
      let result = await client.rpc("arena_ticket_scan", {
        ...input,
        p_override_reason: p.data.overrideReason ?? null,
      });
      if (isSchemaError(result.error?.code)) {
        logAdminRead("front desk ticket scanner", result.error?.code);
        if (p.data.override)
          return fail(
            "Apply the front desk migration to enable audited time overrides.",
            409,
          );
        result = await client.rpc("arena_ticket_scan", input);
        if (isSchemaError(result.error?.code))
          result = await client.rpc("arena_ticket_lookup", {
            p_code: code,
            p_redeem: p.data.redeem,
            p_actor: user.id,
            p_early: false,
          });
      }
      return result.error
        ? fail("Could not validate this ticket.", 409)
        : out(result.data);
    }
    case "session": {
      const p = z
        .object({
          id: uuid,
          change: z.enum([
            "pause",
            "resume",
            "complimentary",
            "interruption",
            "complete",
          ]),
          minutes: z.number().int().min(1).max(120).optional(),
          note: z.string().trim().max(400).optional(),
        })
        .safeParse(body);
      if (!p.success) return fail("Check the session details.");
      const v = p.data;
      const { error } = await client.rpc("arena_live_action", {
        p_id: v.id,
        p_action: v.change,
        p_actor: user.id,
        p_minutes: v.minutes ?? null,
        p_note: v.note ?? "",
      });
      return error
        ? fail(
            error.code === "23P01"
              ? "That change conflicts with another reservation."
              : "This action is unavailable for the current session.",
            409,
          )
        : out({ ok: true });
    }
    case "review upi": {
      const input = z
        .object({
          id: uuid,
          approved: z.boolean(),
          received: price.optional(),
          reference: z
            .string()
            .regex(/^\d{12}$/)
            .optional(),
        })
        .safeParse(body);
      if (
        !input.success ||
        (input.data.approved &&
          (input.data.received === undefined || !input.data.reference))
      )
        return fail(
          "Enter the amount and 12-digit UTR from the received bank transaction.",
        );
      const v = input.data;
      const { error } = await client.rpc("arena_review_upi", {
        p_id: v.id,
        p_actor: user.id,
        p_approved: v.approved,
        p_amount: v.received ?? null,
        p_reference: v.reference ?? null,
      });
      if (!error && v.approved) after(() => dispatchTicketDeliveries(v.id));
      return error
        ? fail(
            error.code === "23505"
              ? "This UTR was already verified for another booking."
              : "The amount, UTR or booking status does not match.",
            409,
          )
        : out({ ok: true });
    }
    case "booking": {
      const b = z
        .object({
          id: uuid,
          status: z.enum([
            "under review",
            "confirmed",
            "rejected",
            "cancelled",
            "rescheduled",
            "ready",
            "started",
            "completed",
            "no-show",
            "expired",
            "refunded",
          ]),
          start: iso.optional(),
          expectedPayment: z
            .enum(["unpaid", "received", "refunded"])
            .optional(),
        })
        .safeParse(body);
      if (!b.success || (b.data.status === "rescheduled" && !b.data.start))
        return fail("Select a valid booking action.");
      const v = b.data;
      if (v.status === "completed") {
        const { error } = await client.rpc("arena_live_action", {
          p_id: v.id,
          p_action: "complete",
          p_actor: user.id,
          p_minutes: null,
          p_note: "",
        });
        return error
          ? fail("There is no active session to complete.", 409)
          : out({ ok: true });
      }
      if (v.status === "rescheduled") {
        const { error } = await client.rpc("arena_move_booking", {
          p_id: v.id,
          p_start: v.start,
          p_actor: user.id,
        });
        return error
          ? fail(
              "The requested time is unavailable or conflicts with a reservation.",
              409,
            )
          : out({ ok: true });
      }
      const r = await client.rpc("arena_staff_booking_change", {
        p_id: v.id,
        p_action: v.status,
        p_actor: user.id,
        p_expected_payment: v.expectedPayment ?? null,
      });
      return r.error
        ? fail(
            r.error.code === "P1605"
              ? "The payment changed while you were editing. Refresh the booking before deciding how to handle it."
              : r.error.code === "23P01"
                ? "The requested time overlaps another reservation."
                : "That action is unavailable for this booking.",
            409,
          )
        : out({ ok: true });
    }
    case "extend": {
      const v = z
        .object({
          id: uuid,
          minutes: z.number().int().min(15).max(720).multipleOf(15),
          charge: price,
        })
        .safeParse(body);
      if (!v.success)
        return fail(
          "Enter a duration in 15-minute increments and an approved charge.",
        );
      const r = await client.rpc("arena_extend", {
        p_id: v.data.id,
        p_minutes: v.data.minutes,
        p_charge: v.data.charge,
        p_actor: user.id,
      });
      return r.error
        ? fail(
            r.error.code === "23P01"
              ? "The extension overlaps another reservation."
              : "The extension is unavailable. Check closing time and payment status.",
            409,
          )
        : out({ ok: true });
    }
    case "delivery check":
    case "delivery test": {
      const schema = z.object({
        channel: z.enum(["email", "whatsapp"]),
        confirmed: z.boolean().optional(),
        recipient: z.string().max(254).optional(),
      });
      const parsed = schema.safeParse(body);
      if (!parsed.success) return fail("Choose a delivery channel.");
      const { channel, recipient, confirmed } = parsed.data;
      const test = body.action === "delivery test";
      const target = (
        channel === "email" ? z.string().trim().email() : phone
      ).safeParse(recipient);
      if (test && (!confirmed || !target.success))
        return fail("Enter a valid authorized recipient and confirm the test.");
      const { data } = await client.rpc("consume_limit", {
        p_key: createHash("sha256")
          .update("delivery-check:" + user.id + ":" + body.action)
          .digest("hex"),
        p_max: test ? 3 : 12,
      });
      if (!data)
        return fail("Wait before running another provider check.", 429);
      return out(
        await deliveryProviderCheck(
          channel,
          test && target.success ? target.data : undefined,
        ),
      );
    }
    case "add ticket delivery": {
      const p = z
        .object({
          id: uuid,
          channel: z.enum(["email", "whatsapp"]),
          recipient: z.string().max(254),
          confirmed: z.literal(true),
        })
        .safeParse(body);
      if (!p.success)
        return fail("Enter an authorized recipient and confirm their consent.");
      const { id, channel, recipient } = p.data;
      const target = (
        channel === "email" ? z.string().trim().email() : phone
      ).safeParse(recipient);
      if (!target.success)
        return fail("Enter a valid recipient address or mobile number.");
      const { data: booking } = await client
        .from("bookings")
        .select("reference")
        .eq("id", id)
        .maybeSingle();
      const key = booking && deliveryTrackingKey(booking.reference);
      if (!key)
        return fail(
          "Configure the tracking signing key and canonical HTTPS site to create a delivery link.",
          409,
        );
      const { error } = await client.rpc("arena_add_ticket_delivery", {
        p_id: id,
        p_actor: user.id,
        p_channel: channel,
        p_recipient: target.data,
        p_hash: createHash("sha256").update(key).digest("hex"),
      });
      if (error)
        return fail(
          "This delivery could not be queued. Check that the ticket is active and the selected channel has no previous send attempt.",
          409,
        );
      after(() => dispatchTicketDeliveries(id));
      return out({ ok: true });
    }
    case "retry ticket email": {
      const p = z
        .object({ id: uuid, confirmed: z.literal(true) })
        .safeParse(body);
      if (!p.success || !deliveryCapabilities().email)
        return fail("Email retry is unavailable.");
      const { data, error } = await client
        .from("ticket_deliveries")
        .update({
          state: "pending",
          attempts: 3,
          next_attempt_at: new Date().toISOString(),
        })
        .eq("booking_id", p.data.id)
        .eq("channel", "email")
        .eq("state", "failed")
        .lte("attempts", 3)
        .gt(
          "first_attempt_at",
          new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString(),
        )
        .select("booking_id")
        .maybeSingle();
      if (error || !data)
        return fail(
          "Only failed email deliveries within the safe retry window can be retried.",
          409,
        );
      await client.from("audit_logs").insert({
        actor: user.id,
        action: "retry ticket email",
        target: p.data.id,
      });
      after(() => dispatchTicketDeliveries(p.data.id));
      return out({ ok: true });
    }
    case "offline payment": {
      const p = z
        .object({
          id: uuid,
          confirmed: z.literal(true),
          method: z.enum(["cash", "upi", "other", "complimentary"]),
          received: price,
          utr: z
            .string()
            .regex(/^\d{12}$/)
            .nullable(),
          note: z.string().trim().max(500),
        })
        .safeParse(body);
      if (!p.success)
        return fail("Confirm the actual payment method and amount.");
      const v = p.data;
      const { error } = await client.rpc("arena_record_offline_payment", {
        p_id: v.id,
        p_actor: user.id,
        p_method: v.method,
        p_amount: v.received,
        p_reference: v.utr,
        p_notes: v.note,
      });
      if (error)
        return fail(
          "Payment could not be recorded. Check the amount, reservation and payment history, or reschedule before accepting payment.",
          409,
        );
      after(() => dispatchTicketDeliveries(v.id));
      return out({ ok: true });
    }
    case "reverse offline": {
      const p = z
        .object({
          id: uuid,
          confirmed: z.literal(true),
          note: z.string().trim().min(5).max(500),
        })
        .safeParse(body);
      if (!p.success) return fail("Confirm the reversal and give a reason.");
      const { error } = await client.rpc("arena_reverse_offline_payment", {
        p_id: p.data.id,
        p_actor: user.id,
        p_notes: p.data.note,
      });
      return error
        ? fail("This payment requires staff review before reversal.", 409)
        : out({ ok: true });
    }
    case "scanner diagnostic": {
      const parsed = z
        .object({
          format: z.enum(["png", "jpeg", "webp", "unsupported"]),
          decoder: z.enum(["zxing", "native and zxing", "image loader"]),
        })
        .safeParse(body);
      if (!parsed.success) return fail("Invalid diagnostic.");
      const { data } = await client.rpc("consume_limit", {
        p_key: createHash("sha256")
          .update("scanner-diagnostic:" + user.id)
          .digest("hex"),
        p_max: 20,
      });
      if (!data) return fail("Diagnostic rate limit reached.", 429);
      return out({
        operationId: await recordOperation(
          "scanner",
          "image decoding",
          parsed.data.format + " · " + parsed.data.decoder,
        ),
      });
    }
    case "manual": {
      const b = z
        .object({
          name: text(100),
          email: z
            .string()
            .trim()
            .pipe(z.union([z.string().email().max(254), z.literal("")]))
            .optional(),
          phone: z
            .string()
            .trim()
            .pipe(z.union([phone, z.literal("").transform(() => null)]))
            .nullable()
            .optional(),
          whatsapp: z
            .string()
            .trim()
            .pipe(z.union([phone, z.literal("").transform(() => null)]))
            .nullable()
            .optional(),
          plan: text(48),
          start: iso,
          eligible: z.literal(true),
          overrideReason: z.string().trim().min(5).max(240).optional(),
          overrideConfirmed: z.literal(true).optional(),
          delivery: z
            .enum(["email", "whatsapp", "both", "in_person"])
            .default("in_person"),
          deliveryConsent: z.boolean().optional(),
          method: z
            .enum([
              "later",
              "famgateway",
              "cash",
              "upi",
              "other",
              "complimentary",
            ])
            .default("later"),
          minutes: z.number().int().min(1).max(1440).optional(),
          discount: price.optional(),
          extra: price.optional(),
          received: price.optional(),
          expected: price.optional(),
          utr: z
            .union([z.string().regex(/^\d{12}$/), z.literal("")])
            .optional(),
          instagram: z.string().max(100).optional(),
          notes: z.string().max(1000).optional(),
          internal: z.string().max(1000).optional(),
          paymentNote: z.string().max(500).optional(),
        })
        .safeParse(body);
      const reject = async (
        stage: string,
        rule: string,
        message: string,
        field?: string,
        code?: string,
        status = 409,
      ) =>
        out(
          {
            error: message,
            field,
            operationId: await recordOperation("manual", stage, rule, code),
          },
          status,
        );
      if (!b.success) {
        const field = String(b.error.issues[0]?.path[0] ?? "details");
        const known = [
          "name",
          "email",
          "phone",
          "whatsapp",
          "plan",
          "start",
          "eligible",
          "overrideReason",
          "overrideConfirmed",
          "delivery",
          "method",
          "minutes",
          "discount",
          "extra",
          "received",
          "expected",
          "utr",
          "instagram",
          "notes",
          "internal",
          "paymentNote",
        ];
        const safe = known.includes(field) ? field : "details";
        return reject(
          "form validation",
          safe,
          "Check this field and try again.",
          safe,
          undefined,
          400,
        );
      }
      const v = b.data;
      if (!v.email && !v.phone)
        return reject(
          "form validation",
          "customer contact required",
          contactRequired,
          "contact",
          undefined,
          400,
        );
      if (v.overrideReason && !v.overrideConfirmed)
        return reject(
          "form validation",
          "schedule override confirmation",
          "Confirm the schedule override.",
          "overrideReason",
        );
      if ((v.delivery === "email" || v.delivery === "both") && !v.email)
        return reject(
          "form validation",
          "email required",
          "Enter the email address for delivery.",
          "email",
        );
      if (
        (v.delivery === "whatsapp" || v.delivery === "both") &&
        !(v.whatsapp || v.phone)
      )
        return reject(
          "form validation",
          "WhatsApp contact required",
          "Enter a mobile or WhatsApp number.",
          "phone",
        );
      if (
        v.method === "complimentary" &&
        (v.paymentNote?.trim().length ?? 0) < 5
      )
        return reject(
          "form validation",
          "complimentary reason",
          "Enter a reason of at least five characters.",
          "paymentNote",
        );
      if (v.method === "famgateway" && !famGatewayAcceptingPayments())
        return reject(
          "gateway availability",
          "live checkout unavailable",
          "FamGateway checkout is currently unavailable.",
          "method",
        );
      if (
        v.method === "famgateway" &&
        Date.parse(v.start) <= Date.now() + 300000
      )
        return reject(
          "form validation",
          "gateway lead time",
          "Choose a slot at least five minutes away.",
          "start",
        );
      const ref =
        "ESC-" +
        new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" })
          .format(new Date(v.start))
          .replaceAll("-", "") +
        "-" +
        randomBytes(4).toString("hex").toUpperCase();
      const deliveryKey = deliveryTrackingKey(ref);
      const key = deliveryKey ?? randomBytes(32).toString("hex");
      const { data, error } = await client.rpc("arena_front_desk_book", {
        p: {
          ...v,
          received: v.method === "complimentary" ? 0 : v.received,
          utr: v.method === "upi" ? v.utr : null,
          reference: ref,
          hash: createHash("sha256").update(key).digest("hex"),
          automated: v.deliveryConsent === true,
        },
        p_actor: user.id,
      });
      const booking = Array.isArray(data) ? data[0] : data;
      if (error || !booking) {
        const issues: Record<string, [string, string, string, string?]> = {
          P1606: [
            "booking validation",
            "customer contact required",
            contactRequired,
            "contact",
          ],
          P1607: [
            "booking validation",
            "invalid email",
            "Enter a valid email address.",
            "email",
          ],
          P1401: [
            "package lookup",
            "package inactive",
            "Choose an active package.",
            "plan",
          ],
          P1402: [
            "reservation validation",
            availabilityMessage(error?.details).slice(0, 100),
            availabilityMessage(error?.details),
            "start",
          ],
          "23P01": [
            "reservation insert",
            "booking conflict",
            "That slot was just reserved. Refresh available times and choose another.",
            "start",
          ],
          P1403: [
            "booking validation",
            "delivery contact required",
            "Add the contact information required for delivery.",
            "delivery",
          ],
          P1404: [
            "pricing validation",
            "invalid or changed total",
            "Check the discount, charges and current package price.",
            "discount",
          ],
          P1405: [
            "payment validation",
            "full amount required",
            "Enter the full amount shown in the booking total.",
            "received",
          ],

          PGRST202: [
            "database RPC",
            "function unavailable",
            "Check that the front desk migrations have been applied.",
          ],
          "42501": [
            "database RPC",
            "permission denied",
            "The database denied access to the front desk booking operation.",
          ],
          "23514": [
            "database write",
            "check constraint",
            "The database rejected a booking rule. Use the operation ID to investigate.",
          ],
          "23502": [
            "database write",
            "required column missing",
            "The database rejected a required value. Use the operation ID to investigate.",
          ],
        };
        const stages = [
          "admin authorization",
          "reservation cleanup",
          "package lookup",
          "reservation validation",
          "booking validation",
          "pricing validation",
          "payment validation",
          "customer write",
          "booking insert",
          "reservation insert",
          "booking history",
          "delivery queue",
          "offline payment and ticket",
          "booking audit",
          "booking result",
        ];
        const stage =
          error?.details && stages.includes(error.details)
            ? error.details
            : undefined;
        const i =
          issues[error?.code ?? ""] ??
          (stage === "offline payment and ticket" && error?.code === "P0001"
            ? [
                "offline payment and ticket",
                "payment or ticket rule rejected",
                "Check the amount and whether the UPI reference was already used.",
                "paymentNote",
              ]
            : [
                "database RPC",
                "booking RPC failed",
                "Could not create the booking. Use the operation ID to investigate.",
              ]);
        return reject(stage ?? i[0], i[1], i[2], i[3], error?.code);
      }
      if (v.method === "famgateway") {
        const checkout = await initializeGatewayCheckout({
          purpose: "booking",
          id: booking.id,
          amount: booking.total,
        });
        if (!checkout.ok) {
          const operationId = await recordOperation(
            "manual",
            "checkout initialization",
            "gateway checkout did not complete",
          );
          return out({
            ok: true,
            id: booking.id,
            tracking: "/track#" + key,
            reference: ref,
            paid: false,
            checkoutError: checkout.message,
            operationId,
          });
        }
      }
      if (booking.payment === "received")
        after(() => dispatchTicketDeliveries(booking.id));
      return out({
        ok: true,
        id: booking.id,
        tracking: "/track#" + key,
        reference: ref,
        paid: booking.payment === "received",
      });
    }
    case "block": {
      const b = z
        .object({
          start: iso,
          end: iso,
          kind: z.enum(["blocked", "maintenance", "giveaway"]),
        })
        .safeParse(body);
      if (!b.success || Date.parse(b.data.start) >= Date.parse(b.data.end))
        return fail("End must be after start.");
      result = await client.from("resource_reservations").insert({
        period: "[" + b.data.start + "," + b.data.end + ")",
        kind: b.data.kind,
      });
      target = b.data.start;
      break;
    }
    case "unblock": {
      const id = uuid.safeParse(body.id);
      if (!id.success) return fail("Invalid reservation.");
      result = await client
        .from("resource_reservations")
        .delete()
        .eq("id", id.data)
        .is("booking_id", null);
      target = id.data;
      break;
    }
    case "rental": {
      const parsed = z
        .object({
          id: uuid,
          confirmed: z.literal(true),
          transition: z.enum(["ready", "collect", "return"]),
        })
        .safeParse(body);
      if (!parsed.success) return fail("Confirm the rental action.");
      const { id, transition } = parsed.data;
      const { error } = await client.rpc("arena_manage_rental", {
        p_id: id,
        p_action: transition,
        p_actor: user.id,
      });
      return error
        ? fail(
            "Check the payment, scheduled pickup window, ticket validity and whether the PS5 has been returned.",
            409,
          )
        : out({ ok: true });
    }
    case "package": {
      const p = z
        .object({
          id: z.string().regex(/^[a-z0-9-]{1,48}$/),
          platform: z.enum(["pc", "ps5"]),
          booking_mode: z.enum(["session", "rental"]).optional(),
          name: text(100),
          minutes: z.number().int().min(15).max(1440).multipleOf(15),
          price,
          discount: price.default(0),
          promo_price: price.nullable().optional(),
          promo_until: iso.nullable().optional(),
          available_from: date.nullable().optional(),
          available_until: date.nullable().optional(),
          description: z.string().max(500).nullable().default(null),
          image: image.nullable().default(null),
          featured: z
            .enum(["recommended", "best value"])
            .nullable()
            .default(null),
          active: z.boolean(),
        })
        .refine(
          (v) =>
            v.discount <= v.price &&
            (v.booking_mode !== "rental" || v.platform === "ps5"),
        )
        .safeParse(body.value);
      if (!p.success) return fail("Invalid plan details.");
      result = await client.from("gaming_packages").upsert(p.data);
      target = p.data.id;
      break;
    }
    case "business contact": {
      const p = z
        .string()
        .regex(/^\+91[6-9]\d{9}$/)
        .safeParse(body.phone);
      if (!p.success)
        return fail("Enter an Indian mobile number including +91.");
      result = await client.rpc("arena_update_contact_phone", {
        p_phone: p.data,
      });
      if (isSchemaError(result.error?.code))
        return fail(
          "Apply the front desk migration to edit the public phone number.",
          409,
        );
      target = "website contact";
      break;
    }
    case "slideshow": {
      const parsed = siteSchema.pick({ offers: true, slideshow: true }).required().safeParse(body.value);
      if (!parsed.success) return fail("Invalid slideshow settings: " + parsed.error.issues[0].message);
      const current = await client.from("website_settings").select("value").eq("id", 1).single();
      if (current.error || !current.data) return fail("Could not read slideshow settings.", 503);
      const updated = await client.from("website_settings")
        .update({ value: { ...current.data.value, ...parsed.data } })
        .eq("id", 1).filter("value", "eq", JSON.stringify(current.data.value))
        .select("id").maybeSingle();
      if (!updated.error && !updated.data) return fail("Website settings changed during this save. Reload and try again.", 409);
      result = updated;
      target = "promotional slideshow";
      break;
    }
    case "site": {
      const p = siteSchema.safeParse(body.value);
      if (!p.success)
        return fail(
          "Invalid settings: " +
            p.error.issues[0].path.join(".") +
            " " +
            p.error.issues[0].message,
        );
      result = await client
        .from("website_settings")
        .update({ value: p.data })
        .eq("id", 1);
      target = "website settings";
      break;
    }
    case "expense": {
      const p = z
        .object({
          label: text(150),
          category: text(100),
          amount: price,
          date,
          actual: z.boolean(),
        })
        .safeParse(body.value);
      const id = z.number().int().positive().optional().safeParse(body.id);
      if (!p.success || !id.success) return fail("Invalid expense details.");
      result = id.data
        ? await client.from("expenses").update(p.data).eq("id", id.data)
        : await client.from("expenses").insert(p.data);
      target = p.data.label;
      break;
    }
    case "inbox": {
      const p = z
        .object({
          id: z.number().int().positive(),
          status: z.enum([
            "new",
            "reviewing",
            "quoted",
            "accepted",
            "scheduled",
            "completed",
            "rejected",
          ]),
          quotation: price.nullable(),
          response: z.string().max(2000),
        })
        .safeParse(body);
      if (!p.success) return fail("Invalid response.");
      const { id, ...patch } = p.data;
      result = await client.from("inbox").update(patch).eq("id", id);
      target = String(id);
      break;
    }
    case "notes": {
      const p = z
        .object({ id: uuid, note: z.string().max(2000) })
        .safeParse(body);
      if (!p.success) return fail("Invalid notes.");
      result = await client
        .from("bookings")
        .update({ internal_notes: p.data.note })
        .eq("id", p.data.id);
      target = p.data.id;
      break;
    }
    case "customer note": {
      const p = z
        .object({ id: uuid, note: z.string().max(2000) })
        .safeParse(body);
      if (!p.success) return fail("Invalid notes.");
      result = await client
        .from("customers")
        .update({ notes: p.data.note })
        .eq("id", p.data.id);
      target = p.data.id;
      break;
    }
    case "customer delete": {
      const id = uuid.safeParse(body.id);
      if (!id.success) return fail("Invalid customer.");
      const r = await client.rpc("arena_delete_customer", {
        p_id: id.data,
        p_actor: user.id,
      });
      return r.error
        ? fail(
            "Could not remove the customer. Resolve any open bookings first.",
            409,
          )
        : out({ ok: true });
    }
    case "read": {
      result = await client
        .from("notifications")
        .update({ read: true })
        .eq("read", false);
      break;
    }
    case "entry": {
      const p = z
        .object({
          id: uuid,
          status: z.enum(["verified", "disqualified"]),
          reason: z.string().max(300),
        })
        .safeParse(body);
      if (
        !p.success ||
        (p.data.status === "disqualified" && !p.data.reason.trim())
      )
        return fail("Enter a reason for disqualification.");
      const { id, ...patch } = p.data;
      result = await client.from("giveaway_entries").update(patch).eq("id", id);
      target = id;
      break;
    }
    case "draw": {
      const r = await client.rpc("arena_draw", { p_actor: user.id });
      return r.error
        ? fail(
            "A draw requires an approved giveaway, a closed entry window and verified entries.",
            409,
          )
        : out({ ok: true });
    }
    case "confirm draw": {
      const v = z.object({ id: uuid, start: iso, end: iso }).safeParse(body);
      if (!v.success || Date.parse(v.data.end) <= Date.parse(v.data.start))
        return fail("Select the prize reservation period.");
      const key = randomBytes(32).toString("hex");
      const reference =
        "ESC-PRIZE-" + randomBytes(4).toString("hex").toUpperCase();
      const { error } = await client.rpc("arena_prize_booking", {
        p_draw: v.data.id,
        p_start: v.data.start,
        p_end: v.data.end,
        p_actor: user.id,
        p_hash: createHash("sha256").update(key).digest("hex"),
        p_reference: reference,
      });
      return error
        ? fail(
            "The prize requires an available 24-hour slot and overnight booking enabled.",
            409,
          )
        : out({ ok: true, tracking: "/track#" + key, reference });
    }
    default:
      return fail("Unknown action.", 404);
  }
  if (result.error)
    return result.error.code === "23P01"
      ? fail("This period overlaps an existing reservation.", 409)
      : fail("The change could not be saved.", 409);
  await client
    .from("audit_logs")
    .insert({ actor: user.id, action: body.action, target });
  if (["site", "slideshow", "package", "business contact"].includes(body.action))
    revalidateTag("arena-public-catalog");
  return out({ ok: true });
}
