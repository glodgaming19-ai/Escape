import { createHash } from "node:crypto";
import { productionSite } from "../lib/site";
import type { Order, Ticket } from "./engine";
import { stamp, money } from "./catalog";
import { balance } from "./ledger";

const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const errors = {
  configuration:
    "Check the production RESEND_API_KEY and TICKET_EMAIL_FROM settings.",
  authorization:
    "Check the Resend API key, sending permissions and verified sender domain.",
  rate: "Resend rate or quota limit reached. Check usage before retrying.",
  rejected:
    "Resend rejected this message. Check the sender, recipient and Resend logs.",
  unknown: "Delivery could not be confirmed. Check Resend before retrying.",
  unverified: "A verified recipient is required.",
};
type Failure = keyof typeof errors;
function failure(reason: Failure) {
  console.warn("Escape email", { reason });
  return {
    ok: false as const,
    error: errors[reason],
    status: reason === "rate" ? 429 : 503,
  };
}
async function send(
  to: string,
  title: string,
  lines: string[],
  key: string,
  invoice?: { filename: string; content: string },
) {
  const from = process.env.TICKET_EMAIL_FROM?.trim();
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (
    !from ||
    !apiKey ||
    process.env.NODE_ENV !== "production" ||
    process.env.VERCEL_ENV !== "production"
  )
    return failure("configuration");
  const html = `<div style="background:#070c19;color:#edf5ff;padding:28px;font:16px/1.6 Arial,sans-serif">
  <div style="max-width:540px;margin:auto;border-top:4px solid #36edff;padding:24px;background:#101c31">
  <strong style="color:#36edff;letter-spacing:2px">ESCAPE GAMING ARENA</strong>
  <h2>${escape(title)}</h2>${lines.map((line) => "<p>" + escape(line) + "</p>").join("")}
  <a style="color:#63ecff" href="${productionSite}/contact">Contact Escape</a>
  <p style="color:#acbbd3;font-size:13px">Pune, Maharashtra · Never share your recovery code or private tracking link.</p></div></div>`;
  try {
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        Authorization: "Bearer " + apiKey,
        "Content-Type": "application/json",
        "Idempotency-Key": createHash("sha256")
          .update(key + "|" + to)
          .digest("hex"),
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject: "Escape Gaming Arena · " + title,
        text: [title, ...lines, productionSite + "/contact"].join("\n"),
        html,
        attachments: invoice ? [invoice] : undefined,
      }),
    });
    if (result.status === 429) return failure("rate");
    if ([401, 403].includes(result.status)) return failure("authorization");
    if (!result.ok)
      return failure(result.status >= 500 ? "unknown" : "rejected");
    const receipt = await result.json();
    if (typeof receipt?.id !== "string" || !receipt.id)
      return failure("unknown");
    return { ok: true as const, id: receipt.id };
  } catch {
    return failure("unknown");
  }
}

export function testDelivery(to: string) {
  return send(
    to,
    "Staff delivery check",
    [
      "Resend accepted a delivery test from the Escape staff dashboard.",
      "This test covers transactional email only. Supabase sends password resets separately.",
    ],
    "staff-test-" + Math.floor(Date.now() / 60000),
  );
}

export async function deliver(
  o: Order,
  body?: Buffer,
  event = "Rental update",
) {
  if (!o.emailVerified) return failure("unverified");
  const title = body && event === "Rental update" ? "Invoice" : event;
  const ledger = balance(o);
  return send(
    o.customer.email,
    title + " · " + o.id,
    [
      o.title + " · " + o.status,
      ...(o.product==="PRIVATE_TEST" ? ["Payment test only. No equipment or delivery."] : ["Delivery · " + stamp(o.start) + " IST", "Collection · " + stamp(o.end) + " IST"]),
      "Payment · " + ledger.status,
      "Net rental paid · " +
        money(ledger.revenue) +
        " · Deposit held · " +
        money(ledger.held),
      "Use your private tracking link for the latest details.",
    ],
    o.id +
      "-" +
      title +
      "-" +
      (body
        ? o.invoice + "-" + Math.floor(Date.now() / 60000)
        : o.history.length),
    body
      ? {
          filename:
            (title.endsWith("Receipt") ? "Receipt-" + o.id : o.invoice) + ".pdf",
          content: body.toString("base64"),
        }
      : undefined,
  );
}

export async function ticketNotice(
  t: Ticket,
  o: Order | undefined,
  reply: boolean,
  revision: number,
) {
  if (
    !o?.emailVerified ||
    !t.order ||
    o.id !== t.order ||
    o.customer.email.toLowerCase() !== t.email.toLowerCase()
  )
    return;
  const kind = t.topic === "Feedback" ? "Feedback" : "Support";
  return send(
    o.customer.email,
    kind + (reply ? " update" : " received"),
    [
      reply
        ? "Your request has been updated. Open your private tracking link for the response."
        : "Thank you for contacting Escape. Keep your private tracking link to view updates.",
      "Reference · " + t.id,
    ],
    t.id + "-" + revision + "-" + reply,
  );
}

export function sendCheckoutCode(email: string, code: string, nonce: string) {
  return send(email, "Verify your rental email", [
    "Enter this code on the Escape checkout page to receive your receipt.",
    code,
    "Valid for 10 minutes. No booking or charge has been made. Ignore this message if you did not request it.",
  ], "checkout-code-" + nonce);
}
