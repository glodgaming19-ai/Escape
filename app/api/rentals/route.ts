import { dateKey } from "../../../rental/catalog";
import { checkoutAccess, launchReady, mailReady } from "../../../rental/launch";
import { requestCheckoutCode, verifyCheckoutEmail } from "../../../rental/checkout-email";
import { reservationsReleased } from "../../../lib/deployment";
import { famGatewayConfig } from "../../../lib/famgateway-config";
import { reserve } from "../../../rental/gateway";
import {
  checkoutView,
  gatewayReady,
  initialize,
  reconcile,
} from "../../../rental/gateway-service";
import { traced } from "../../../rental/monitor";
import { deliver, ticketNotice, testDelivery } from "../../../rental/mail";
import { after, NextRequest, NextResponse } from "next/server";
import { health, measure } from "../../../rental/monitor";
import { staffMember } from "../../../lib/admin";
import { allowedOrigin } from "../../../lib/request-origin";
import { db, localMode } from "../../../lib/db";
import { z } from "zod";
import { commit, readState } from "../../../rental/store";
import {
  adminChange,
  expire,
  area,
  calendar,
  createOrder,
  replay,
  enquiry,
  followUp,
  hash,
  privateOrder,
  tracking,
} from "../../../rental/engine";
import { privateMode, privateState, issuePackage, priorPayment } from "../../../rental/private-package";
import { check, RentalError, shop } from "../../../rental/config";
const out = (v: unknown, status = 200) =>
  NextResponse.json(v, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
async function handle(req: NextRequest) {
  if (Number(req.headers.get("content-length")) > 300000)
    return Response.json({ error: "Request too large." }, { status: 413 });
  if (!allowedOrigin(req, true)) return out({ error: "Invalid origin." }, 403);
  try {
    const raw = await req.text();
    check(raw.length < 300000, "Request too large.");
    const d = z.record(z.string(), z.any()).parse(JSON.parse(raw)),
      action = z.string().max(40).parse(d.action);
    const send = (value: unknown, status = 200) => {
      const response = out(value, status);
      if (
        [
          "track",
          "calendar",
          "order",
          "ask",
          "admin",
          "change",
          "area",
          "orders",
          "diagnose",
          "queue",
        ].includes(action)
      )
        response.headers.set("X-Operation", "rentals." + action);
      return response;
    };
    const purchase = ["calendar", "order", "checkoutCode"].includes(action);
    const production = process.env.VERCEL_ENV === "production";
    const trial = action==="privateShop" || (purchase && d.invite !== undefined);
    if (purchase && !trial && !(await checkoutAccess()))
      return send({ error: "Reservations are paused. Contact Escape for updates." }, 503);
    const restricted = [
      "offer", "priorPayment", "testEmail",
      "admin",
      "change",
      "scan",
      "assign",
      "queue",
      "health",
      "diagnose",
      "reconcile",
      "orders",
    ].includes(action);
    const staff = restricted ? await staffMember() : null;
    if (restricted && !staff) return send({ error: "Sign in required." }, 401);
    if (staff) {
      const limit = await db().rpc("consume_limit", {
        p_key: hash("staff:" + staff.id),
        p_max: 600,
      });
      if (limit.data !== true)
        return send({ error: "Please slow down and retry." }, 429);
      if (action === "queue") {
        const s = await readState();
        const rows =
          staff.role === "support"
            ? s.requests.map((r) => ({
                id: r.id,
                email: r.email,
                topic: r.topic,
                status: r.status,
                details: r.details,
              }))
            : staff.role === "delivery"
              ? s.orders
                  .filter((o) =>
                    [
                      "Preparing",
                      "Out for Delivery",
                      "Collection Scheduled",
                      "Return Due",
                    ].includes(o.status),
                  )
                  .map((o) => ({
                    id: o.id,
                    start: new Date(o.start).toISOString(),
                    end: new Date(o.end).toISOString(),
                    address: o.customer.address,
                    phone: o.customer.phone,
                    status: o.status,
                  }))
              : staff.role === "finance"
                ? s.orders.filter(o=>o.product!=="PRIVATE_TEST").flatMap((o) =>
                    o.payments.map((p) => ({
                      id: o.id,
                      type: p.type,
                      paise: p.amount,
                      reference: p.reference,
                      verified: p.verified,
                    })),
                  )
                : [];
        return send(rows);
      }
      if (!["owner", "admin"].includes(staff.role))
        return send({ error: "Access denied." }, 403);
      if(action==="priorPayment" || action==="offer"){
        check(staff.role==="owner","Owner approval required.");
        const state=await readState();
        privateMode(state);
        const prior=await priorPayment();
        if(action==="priorPayment")return send({prior});
        check(state.revision===d.revision,"Reload the Control Centre.");
        check(state.config.settings.policiesApproved && state.config.settings.deliveryEnabled && state.config.areas.some(a=>a.enabled) && state.config.settings.holdMinutes>=11,
          "Check terms approval, delivery, service area and hold time first.");
        const link=issuePackage(state,d,prior,Date.now());
        await commit(state,staff.id,"Private test invitation issued",prior);
        return send({link});
      }
      if (action === "testEmail") {
        if (localMode()) return send({error:"Production only."},403);
        const client = db();
        const quota = await client.rpc("consume_limit", {p_key:hash("test-mail:"+staff.id),p_max:2});
        if (quota.data !== true) return send({error:"Wait ten minutes before another test."},429);
        const {data:{user}} = await client.auth.admin.getUserById(staff.id);
        if (!user?.email_confirmed_at || !user.email) return send({error:"Confirmed staff email required."},403);
        const result = await testDelivery(user.email);
        return send(result, result.ok ? 200 : result.status);
      }
      if (action === "orders") {
        const filter = z
          .object({
            query: z.string().max(254),
            date: z.union([z.literal(""), z.string().date()]),
            status: z.string().max(50),
            offset: z.number().int().min(0).max(1000000),
          })
          .parse(d);
        const result = await db().rpc("rental_orders_page", {
          term: filter.query.trim(),
          since_date: filter.date || null,
          state_filter: filter.status,
          offset_rows: filter.offset,
        });
        // V2 still has rental_read, but lacks the paginated operations RPC.
        // Only an authenticated owner/admin can reach this branch.
        if (["PGRST202", "42883"].includes(result.error?.code || "")) {
          const { orders } = await readState();
          const term = filter.query.trim().toLowerCase();
          const matches = orders.filter(o =>
            (!filter.status || filter.status === o.status) &&
            (!term || [o.id, o.customer.name, o.customer.email, o.customer.phone,
              ...o.units, ...o.payments.map(p => p.reference)]
              .join(" ").toLowerCase().includes(term)) &&
            (!filter.date || [o.created, o.start, o.end, ...o.payments.map(p => p.at)]
              .some(t => dateKey(t) === filter.date)));
          return send({
            count: matches.length,
            rows: matches.slice(filter.offset, filter.offset + 20).map(o => ({
              id: o.id, customer: { name: o.customer.name }, status: o.status,
              start: o.start, end: o.end, driver: o.driver, invoice: o.invoice,
              base: o.base, extras: o.extras, games: o.games, discount: o.discount,
              deposit: o.deposit,
              payments: o.payments.map(({type, amount, verified, settledAmount}) =>
                ({type, amount, verified, settledAmount})),
            })),
          });
        }
        check(
          !result.error,
          "Order search unavailable. Check the operations migration.",
        );
        const slice = { orders: result.data.rows };
        expire(slice, Date.now());
        return send(result.data);
      }
      if (action === "assign" || action === "health") {
        if (staff.role !== "owner")
          return send({ error: "Owner access required." }, 403);
        if (action === "health") return send(health());
        const target_id = z.string().uuid().parse(d.id);
        const permission = z
          .enum(["admin", "delivery", "finance", "support", "revoked"])
          .parse(d.role);
        if (permission !== "revoked" && !localMode()) {
          const target = await db().auth.admin.getUserById(target_id);
          check(
            !target.error && target.data.user?.email_confirmed_at,
            "Select an existing staff account with a confirmed email.",
          );
        }
        const result = await db().rpc("rental_assign", {
          person: staff.id,
          target_id,
          permission,
        });
        check(!result.error, "Check the staff ID and owner permissions.");
        return send({ ok: true });
      }
    }
    if (!staff) {
      if (
        ![
          "area",
          "privateShop",
          "checkoutCode",
          "calendar",
          "track",
          "order",
          "followup",
          "verifyPayment",
          "resume",
          "ask",
          "vital",
        ].includes(action)
      )
        return send({ error: "Unknown request." }, 400);
      const ip =
        req.headers.get("x-vercel-forwarded-for") ||
        req.headers.get("x-real-ip") ||
        "local";
      const { data } = await db().rpc("consume_limit", {
        p_key: hash("v2:" + action + ":" + ip),
        p_max: action === "checkoutCode" ? 5 : ["order", "followup", "resume", "ask"].includes(action)
          ? 12
          : action === "verifyPayment"
            ? 180
            : 250,
      });
      if (data !== true)
        return send(
          {
            error:
              "Service unavailable or too many requests. Try again in a few minutes.",
          },
          429,
        );
    }
    if (action === "vital") {
      const sample = z
        .object({
          metric: z.enum(["INP", "LCP", "CLS", "TTFB"]),
          value: z.number().min(0).max(300000),
        })
        .parse(d);
      measure("browser." + sample.metric, sample.value);
      return send({ ok: true });
    }
    if (action === "area") {
      const { data, error } = await db().rpc("rental_catalog");
      check(!error && data, "Delivery areas have not been configured yet.");
      return send({
        eligible: area(
          data,
          z.string().max(160).parse(d.query),
          z
            .string()
            .regex(/^\d{6}$/)
            .optional()
            .parse(d.pin),
        ),
      });
    }
    const mode =
      action === "admin" && d.overview
        ? "overview"
        : action === "calendar" || action === "diagnose" || action === "checkoutCode"
          ? "calendar"
          : action === "track" || action === "verifyPayment"
            ? "track"
            : "full";
    const s = await readState(
        mode,
        mode === "track" ? z.string().max(80).parse(d.id) : "",
      ),
      now = Date.now();
    let checkout = s;
    if (trial) {
      check(production && mailReady() && await gatewayReady(),"Private automatic checkout unavailable.");
      checkout=privateState(s,d,now);
      if(action==="privateShop")return send({...shop(checkout.config,now),automatic:true});
    }
    if (purchase && !trial && production &&
        (s.revision < 0 || !mailReady() || !launchReady(s.config, now) ||
          (action!=="checkoutCode" && d.product!=="PS5") ||
          (action==="order" && d.paymentMode!=="automatic")))
      return send({error:"Rentals are unavailable. No new payment was requested."},503);
    switch (action) {
      case "checkoutCode": {
        if (!production || !(await gatewayReady()))
          return send({error:"Online checkout is temporarily unavailable."},503);
        const result = await requestCheckoutCode(d.email);
        return send(result,result.status);
      }
      case "admin": {
        const cfg = famGatewayConfig();
        return send({
          ...s,
          gatewayStatus: {
            configured: cfg.configured,
            enabled: reservationsReleased() && await gatewayReady(),
          },
        });
      }
      case "scan": {
        const o = s.orders.find(
          (x) => x.pass && x.pass === d.pass && x.status === "Out for Delivery",
        );
        check(o, "No eligible handover found.");
        return send({ id: o.id });
      }
      case "change": {
        if (d.op === "payment") {
          const entry = s.orders
            .find((o) => o.id === d.id)
            ?.payments.find(
              (p) =>
                p.reference.toLowerCase() ===
                String(d.value?.reference).trim().toLowerCase(),
            );
          if (entry) {
            check(
              entry.amount === d.value.amount &&
                (entry.type === d.value.type ||
                  (entry.type === "Refund reconciled" &&
                    d.value.type === "Pending refund")) &&
                entry.settles === d.value.settles?.trim() &&
                entry.method === d.value.method?.trim() &&
                entry.evidence === d.value.evidence?.trim() &&
                (entry.verified === d.value.verified ||
                  [
                    "Processing",
                    "Cancelled",
                    "Failed",
                    "Pending refund",
                    "Refund reconciled",
                  ].includes(entry.type)),
              "This payment reference already has different details.",
            );
            return send({ ok: true, replayed: true });
          }
        }
        check(
          d.revision === s.revision,
          "Another update arrived. Refresh and retry.",
        );
        if (d.op === "configure" && staff!.role !== "owner") {
          for (const field of ["manualFallback", "gtaVerified"] as const)
            check(
              d.value?.settings?.[field] === s.config.settings[field],
              "Only the owner may change checkout and game permissions.",
            );
        }
        const target = adminChange(s, d, now);
        await commit(
          s,
          staff!.id,
          d.op + (d.op === "transition" ? " • " + d.value.status : ""),
          target,
        );
        const changed = s.orders.find((o) => o.id === target);
        if (changed?.emailVerified && ["verify","payment","transition","schedule"].includes(d.op)) {
          const event = d.op === "payment" ? "Payment update" : d.op === "verify" ? "Booking summary" : "Rental update";
          after(async () => { await deliver(changed, undefined, event); });
        }
        if (d.op === "request") {
          const ticket = s.requests.find(t=>t.id===target);
          if (ticket) after(async () => {
            await ticketNotice(ticket,s.orders.find(o=>o.id===ticket.order),true,s.revision);
          });
        }
        return send({ ok: true });
      }
      case "resume": {
        const key = z.string().uuid().parse(d.requestKey);
        const order = s.orders.find(
          (x) => x.gateway && x.requestHash === hash(key),
        );
        check(order, "Payment not found. Check your private link.");
        return send({ id: order.id, token: hash("rental:" + key) });
      }
      case "verifyPayment":
      case "reconcile": {
        const o =
          action === "reconcile"
            ? s.orders.find((x) => x.id === d.id)
            : privateOrder(s, d);
        check(o?.gateway, "No payment session.");
        let updated = o;
        if (
          o.gateway.id &&
          !o.gateway.utr &&
          (action === "reconcile" ||
            o.gateway.state === "pending" ||
            d.final === true)
        ) {
          try {
            updated = await reconcile(o);
          } catch {
            return send(
              {
                error:
                  "Verification delayed. Retry the status check without paying again.",
              },
              503,
            );
          }
        }
        return send(
          action === "reconcile" ? { ok: true } : checkoutView(updated),
        );
      }
      case "diagnose":
        return send(calendar(s, d, now, await gatewayReady()));
      case "calendar": {
        check(
          s.revision >= 0,
          "Rental scheduling is offline while the database is upgraded.",
        );
        const automatic = await gatewayReady();
        if (production && !automatic) return send({error:"Online checkout is temporarily unavailable."},503);
        const { diagnostics, ...result } = calendar(checkout, d, now, automatic);
        // Staff diagnostics still show future stock while the public gate is closed.
        if (result.closed)
          return send({
            ...result,
            dates: [],
            extras: {},
            reason: result.closed,
          });
        return send({ ...result, automatic });
      }
      case "order":
      case "ask": {
        const automatic = action === "order" && d.paymentMode === "automatic";
        if (action === "order") {
          z.string().uuid().parse(d.requestKey);
          const previous = replay(s, d);
          if (previous) return send(previous);
          check(
            automatic
              ? await gatewayReady()
              : d.paymentMode === "manual" && s.config.settings.manualFallback,
            "Online checkout is unavailable. No payment was requested. Retry later or contact Escape.",
          );
        }
        const r =
          action === "order"
            ? createOrder(checkout, d, now, automatic)
            : enquiry(s, d, now);
        const target = automatic
          ? s.orders.find((o) => o.id === r.id)
          : undefined;
        if (target) {
          if(trial){
            check(target.product==="PRIVATE_TEST" && !target.units.length && !target.kinds.length && s.config.privateOffer,"Invalid test allocation.");
            check(await priorPayment()===s.config.privateOffer.prior,"Earlier payment needs review.");
            s.config.privateOffer.order=target.id;
          }
          reserve(target, now);
          check(await verifyCheckoutEmail(target.customer.email, d.emailProof),
            "Check your email code or request a new one. No payment has been made.");
          target.emailVerified = true;
        }
        try {
          await commit(s, "customer", action, r.id);
        } catch (error) {
          if (action === "order") {
            const previous = replay(await readState(), d);
            if (previous) return send(previous);
          }
          throw error;
        }
        if (action === "ask") {
          const ticket = s.requests.find(t=>t.id===r.id);
          if (ticket) after(async () => {
            await ticketNotice(ticket,s.orders.find(o=>o.id===ticket.order),false,s.revision);
          });
        }
        if (target?.gateway) await initialize(target.id, target.gateway);
        return send(r);
      }
      case "followup": {
        check(s.revision >= 0, "Feedback updates are offline.");
        const target = followUp(s, d, now);
        await commit(s, "customer", "followup", target);
        return send({ ok: true });
      }
      case "track": {
        if (String(d.id).startsWith("ESC-ASK-")) {
          const t = s.requests.find(
            (x) => x.id === d.id && x.secret === hash(String(d.token)),
          );
          check(t, "Check your enquiry credentials.");
          return send({
            id: t.id,
            topic: t.topic,
            response: t.response,
            thread: t.thread,
            status: t.status,
            amount: t.amount,
          });
        }
        return send(tracking(s, privateOrder(s, d)));
      }
      default:
        return send({ error: "Unknown request." }, 404);
    }
  } catch (e) {
    if (e instanceof RentalError) return out({ error: e.message }, 409);
    if (e instanceof z.ZodError)
      return out(
        {
          error:
            "Check " +
            e.issues[0].path.join(" › ") +
            ". " +
            e.issues[0].message,
        },
        400,
      );
    if (e instanceof SyntaxError || e instanceof RangeError)
      return out({ error: "Invalid input." }, 400);
    console.error(
      "Rental request failed",
      e instanceof Error ? e.name : "unknown",
    );
    return out(
      { error: "Rental service unavailable. Please retry later." },
      503,
    );
  }
}

export const POST = traced("rentals", handle);
