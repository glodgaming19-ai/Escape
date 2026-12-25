import { deliver } from "../../../rental/mail";
import { after, NextRequest, NextResponse } from "next/server";
import { admin } from "../../../lib/admin";
import { allowedOrigin } from "../../../lib/request-origin";
import { db } from "../../../lib/db";
import { z } from "zod";
import { commit, readState } from "../../../rental/store";
import {
  adminChange,
  area,
  calendar,
  createOrder,
  enquiry,
  hash,
  privateOrder,
  tracking,
} from "../../../rental/engine";
import { check, RentalError } from "../../../rental/config";
const out = (v: unknown, status = 200) =>
  NextResponse.json(v, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function POST(req: NextRequest) {
  if (!allowedOrigin(req, true)) return out({ error: "Invalid origin." }, 403);
  try {
    const raw = await req.text();
    check(raw.length < 300000, "Request too large.");
    const d = JSON.parse(raw),
      action = z.string().max(40).parse(d.action);
    const staff = ["admin", "change", "scan"].includes(action)
      ? await admin()
      : null;
    if (["admin", "change", "scan"].includes(action) && !staff)
      return out({ error: "Sign in required." }, 401);
    if (!staff) {
      const ip =
        req.headers.get("x-vercel-forwarded-for") ||
        req.headers.get("x-real-ip") ||
        "local";
      const { data } = await db().rpc("consume_limit", {
        p_key: hash("v2:" + action + ":" + ip),
        p_max: ["order", "ask"].includes(action) ? 12 : 250,
      });
      if (data !== true)
        return out(
          {
            error:
              "Service unavailable or too many requests. Try again in a few minutes.",
          },
          429,
        );
    }
    const s = await readState(),
      now = Date.now();
    switch (action) {
      case "admin":
        return out(s);
      case "scan": {
        const o = s.orders.find(
          (x) => x.pass && x.pass === d.pass && x.status === "Out for Delivery",
        );
        check(o, "No eligible handover found.");
        return out({ id: o.id });
      }
      case "change": {
        check(
          d.revision === s.revision,
          "Another update arrived. Refresh and retry.",
        );
        const target = adminChange(s, d, now);
        await commit(
          s,
          staff!.id,
          d.op + (d.op === "transition" ? " • " + d.value.status : ""),
          target,
        );
        const changed = s.orders.find((o) => o.id === target);
        if (
          changed?.emailVerified &&
          ["payment", "transition", "schedule"].includes(d.op)
        ) {
          after(async () => {
            if (!(await deliver(changed)))
              console.warn("Rental update not sent", changed.id);
          });
        }
        return out({ ok: true });
      }
      case "area":
        return out({
          eligible: area(
            s.config,
            z.string().max(160).parse(d.query),
            z
              .string()
              .regex(/^\d{6}$/)
              .optional()
              .parse(d.pin),
          ),
        });
      case "calendar":
        return out(calendar(s, d, now));
      case "order":
      case "ask": {
        const r =
          action === "order" ? createOrder(s, d, now) : enquiry(s, d, now);
        await commit(s, "customer", action, r.id);
        return out(r);
      }
      case "track": {
        if (String(d.id).startsWith("ESC-ASK-")) {
          const t = s.requests.find(
            (x) => x.id === d.id && x.secret === hash(String(d.token)),
          );
          check(t, "Check your enquiry credentials.");
          return out({
            id: t.id,
            topic: t.topic,
            response: t.response,
            status: t.status,
            amount: t.amount,
          });
        }
        return out(tracking(s, privateOrder(s, d)));
      }
      default:
        return out({ error: "Unknown request." }, 404);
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
