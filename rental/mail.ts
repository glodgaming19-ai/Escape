import { siteOrigin } from "../lib/site";
import type { Order } from "./engine";
import { stamp } from "./catalog";
export async function deliver(o: Order, body?: Buffer) {
  const from = process.env.TICKET_EMAIL_FROM,
    key = process.env.RESEND_API_KEY;
  if (
    !o.emailVerified ||
    !from ||
    !key ||
    process.env.NODE_ENV !== "production" ||
    process.env.VERCEL_ENV !== "production"
  )
    return false;
  const name = body ? "Invoice" : "Rental update";
  const lines = [
    o.title,
    o.status,
    o.history.at(-1)?.event || "",
    "Delivery · " + stamp(o.start) + " IST",
    "Collection · " + stamp(o.end) + " IST",
    "Use your private tracking link for details or contact Escape through " +
      siteOrigin() +
      "/contact.",
  ];
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: "Bearer " + key,
      "Content-Type": "application/json",
      "Idempotency-Key":
        o.id +
        "-" +
        (body
          ? "invoice-" + o.invoice + "-" + Math.floor(Date.now() / 60000)
          : o.history.length),
    },
    body: JSON.stringify({
      from,
      to: [o.customer.email],
      subject: "Escape Gaming Arena • " + name + " • " + o.id,
      text: lines.join("\n"),
      html:
        '<div style="font:16px Arial;color:#eaf6ff;background:#070c19;padding:28px"><strong style="color:#56eaff">ESCAPE GAMING ARENA</strong><h2>' +
        name +
        "</h2>" +
        lines
          .map(
            (line) =>
              "<p>" +
              line
                .replaceAll("&", "&amp;")
                .replaceAll("<", "&lt;")
                .replaceAll(">", "&gt;") +
              "</p>",
          )
          .join("") +
        "</div>",
      attachments: body
        ? [{ filename: o.invoice + ".pdf", content: body.toString("base64") }]
        : undefined,
    }),
  }).catch(() => null);
  return response?.ok === true;
}
