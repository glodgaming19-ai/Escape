import { productionSite } from "../../../lib/site";
import { traced } from "../../../rental/monitor";
import { deliver } from "../../../rental/mail";
import { NextRequest } from "next/server";
import { db } from "../../../lib/db";
import { admin } from "../../../lib/admin";
import { allowedOrigin } from "../../../lib/request-origin";
import { logAction, readState } from "../../../rental/store";
import { hash } from "../../../rental/engine";
import { balance, charge } from "../../../rental/ledger";
import { stamp, money, policyNames } from "../../../rental/catalog";
import { PDFDocument, rgb } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { readFile } from "node:fs/promises";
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
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const font = await pdf.embedFont(
    await readFile("public/document-fonts/NotoSans-Regular.ttf"),
    { subset: true },
  );
  const logo = await pdf.embedPng(
    await readFile("public/escape-ticket-logo.png"),
  );
  let page = pdf.addPage(),
    y = 800;
  page.drawImage(logo, { x: 40, y: 742, width: 72, height: 60 });
  page.drawText("ESCAPE GAMING ARENA    /    " + kind.toUpperCase(), {
    x: 132,
    y: 767,
    size: 16,
    font,
    color: rgb(0, 0.23, 0.52),
  });
  y = 713;
  function line(str: string) {
    let text = "";
    function draw() {
      if (y < 45) {
        page = pdf.addPage();
        y = 790;
      }
      page.drawText(text, { font, x: 40, y, size: 11 });
      y -= 17;
      text = "";
    }
    for (const c of str.replace(/[\x00-\x1f]/g, " ")) {
      if (font.widthOfTextAtSize(text + c, 11) > 508) draw();
      text += c;
    }
    draw();
    y -= 5;
  }
  line(
    (kind === "Invoice"
      ? o.invoice
      : kind === "Receipt"
        ? "RCPT-" + o.id
        : "") +
      "   " +
      o.id +
      "    /    " +
      stamp(o.created),
  );
  line(
    o.customer.name +
      "   •   " +
      o.customer.email +
      "   •   " +
      o.customer.locality,
  );
  line(o.title + "   /   " + o.plan + "   /   " + o.days + " days");
  line(stamp(o.start) + " to " + stamp(o.end) + " IST");
  line([...o.items, ...o.additionalTitles].join(" • "));
  line(
    "Rental " +
      money(o.base) +
      "    Add-ons " +
      money(o.extras) +
      "    Games " +
      money(o.games) +
      "    Discount " +
      money(o.discount),
  );
  line(
    "Delivery ₹0    Collection ₹0    Refundable deposit " + money(o.deposit),
  );
  line(
    "Total " +
      money(charge(o) + o.deposit) +
      "    /    " +
      o.status +
      "    /    " +
      balance(o).status,
  );
  if (kind === "Quotation")
    line(
      "A request does not guarantee a reservation. This quotation is not proof of payment.",
    );
  if (kind === "Agreement") {
    line(
      "Accepted by adult renter or guardian • Version " +
        o.agreement.version +
        " • " +
        stamp(o.agreement.at),
    );
    line(o.agreement.conditions + " " + o.agreement.refundTimeline);
    o.agreement.policies.forEach((x, i) => {
      line(policyNames[i]);
      line(x);
    });
  } else
    for (const p of o.payments.filter((p) => p.verified))
      line(
        [stamp(p.at), p.type, money(p.amount), p.method, p.reference].join(
          "  /  ",
        ),
      );
  line(new URL(productionSite).host + "   •   Pune, Maharashtra");
  const bytes = Buffer.from(await pdf.save());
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
