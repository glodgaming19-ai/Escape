import { rentalPdf } from "../../../rental/pdf";
import { traced } from "../../../rental/monitor";
import { deliver } from "../../../rental/mail";
import { NextRequest } from "next/server";
import { db } from "../../../lib/db";
import { admin } from "../../../lib/admin";
import { allowedOrigin } from "../../../lib/request-origin";
import { logAction, readState } from "../../../rental/store";
import { hash } from "../../../rental/engine";
async function handle(req: NextRequest) {
  if (Number(req.headers.get("content-length")) > 4096)
    return Response.json({ error: "Request too large." }, { status: 413 });
  if (!allowedOrigin(req, true)) return new Response(null, { status: 403 });
  const ip =
    req.headers.get("x-vercel-forwarded-for") ||
    req.headers.get("x-real-ip") ||
    "local";
  const limit = await db().rpc("consume_limit", {
    p_key: hash("rental-doc:" + ip),
    p_max: 60,
  });
  if (limit.data !== true) return new Response(null, { status: 429 });
  const body = await req.json().catch(() => ({})),
    s = await readState("track", String(body.id).slice(0, 80));
  const o = body.token
    ? s.orders.find((x) => x.id === body.id)
    : (await admin())
      ? s.orders.find((x) => x.id === body.id)
      : null;
  if (!o || (body.token && o.secret !== hash(String(body.token))))
    return new Response(null, { status: 404 });
  const { kind } = body;
  if (
    !["Quotation", "Invoice", "Receipt", "Agreement"].includes(kind) ||
    (kind === "Invoice" && !o.invoice) ||
    (kind === "Receipt" && !o.payments.some((p) => p.verified))
  )
    return new Response(null, { status: 400 });
  const staff = body.send ? await admin() : null;
  if (body.send && (!staff || !o.emailVerified || !["Invoice","Receipt"].includes(kind)))
    return new Response(null, { status: 403 });
  const bytes = await rentalPdf(o, kind);
  if (body.send && staff) {
    await logAction(staff.id, kind+" email requested", o.id);
    const result = await deliver(o, bytes, kind);
    return result.ok ? Response.json({sent:true}) : Response.json({sent:false,error:result.error},{status:result.status});
  }
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Cache-Control": "private, no-store",
      "Content-Disposition":
        'attachment; filename="' + o.id + "-" + kind + '.pdf"',
    },
  });
}

export const POST = traced("document", handle);
