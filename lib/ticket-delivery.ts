import { createHash, createHmac } from "node:crypto";
import { db, localMode } from "./db";

function ticketDeliveryConfig() {
  const key = process.env.TICKET_DELIVERY_SIGNING_KEY?.trim() ?? "";
  let origin = "";
  try {
    const url = new URL(process.env.SITE_URL ?? "");
    if (url.protocol === "https:" && url.href === url.origin + "/")
      origin = url.origin;
  } catch {}
  const enabled = key.length >= 32 && Boolean(origin) && !localMode();
  const resendKey = process.env.RESEND_API_KEY?.trim();
  const emailFrom = process.env.TICKET_EMAIL_FROM?.trim();
  const whatsappToken = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim() ?? "";
  const template = process.env.WHATSAPP_TICKET_TEMPLATE?.trim() ?? "";
  const language = process.env.WHATSAPP_TICKET_LANGUAGE?.trim() || "en";
  return {
    enabled,
    key,
    origin,
    resendKey,
    emailFrom,
    whatsappToken,
    phoneId,
    template,
    language,
    email: enabled && Boolean(resendKey && emailFrom),
    whatsapp:
      enabled &&
      Boolean(
        whatsappToken && /^\d+$/.test(phoneId) && /^[a-z0-9_]+$/.test(template),
      ),
  };
}

export function deliveryCapabilities() {
  const { email, whatsapp } = ticketDeliveryConfig();
  return { email, whatsapp };
}

export function deliveryTrackingKey(reference: string) {
  const { enabled, key } = ticketDeliveryConfig();
  if (!enabled) return null;
  return createHmac("sha256", key)
    .update("escape-ticket:" + reference)
    .digest("hex");
}

type Delivery = {
  booking_id: string;
  channel: "email" | "whatsapp";
  claim_id: string;
  attempts: number;
  reference: string;
  email: string;
  phone: string | null;
  tracking_hash: string;
};

async function send(delivery: Delivery) {
  const config = ticketDeliveryConfig();
  const key = deliveryTrackingKey(delivery.reference);
  if (
    !key ||
    createHash("sha256").update(key).digest("hex") !== delivery.tracking_hash
  )
    return "failed";
  const link = config.origin + "/track#" + key;
  const email = delivery.channel === "email";
  if (!email && !/^\+91[6-9]\d{9}$/.test(delivery.phone ?? "")) return "failed";
  let details = "";
  if (email) {
    const { data } = await db()
      .from("bookings")
      .select("plan_name,starts_at")
      .eq("id", delivery.booking_id)
      .maybeSingle();
    if (data)
      details =
        data.plan_name +
        " · " +
        new Intl.DateTimeFormat("en-IN", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "Asia/Kolkata",
        }).format(new Date(data.starts_at)) +
        " IST\n";
  }
  try {
    const response = await fetch(
      email
        ? "https://api.resend.com/emails"
        : "https://graph.facebook.com/v23.0/" + config.phoneId + "/messages",
      {
        method: "POST",
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(7500),
        headers: {
          Authorization:
            "Bearer " + (email ? config.resendKey : config.whatsappToken),
          "Content-Type": "application/json",
          ...(email
            ? { "Idempotency-Key": "escape-ticket-" + delivery.booking_id }
            : {}),
        },
        body: JSON.stringify(
          email
            ? {
                from: config.emailFrom,
                to: [delivery.email],
                subject: "Your Escape Gaming Arena ticket",
                text:
                  "Your booking " +
                  delivery.reference +
                  " is confirmed. Open your private ticket and download your invoice here.\n\n" +
                  details +
                  link +
                  "\n\nKeep this link private.",
              }
            : {
                messaging_product: "whatsapp",
                to: delivery.phone!.slice(1),
                type: "template",
                template: {
                  name: config.template,
                  language: { code: config.language },
                  components: [
                    {
                      type: "body",
                      parameters: [{ type: "text", text: link }],
                    },
                  ],
                },
              },
        ),
      },
    );
    void response.body?.cancel().catch(() => {});
    if (response.ok) return "sent";
    if (
      delivery.attempts < 4 &&
      (response.status === 429 || (email && response.status >= 500))
    )
      return "pending";
  } catch {
    // Resend deduplicates retries. A WhatsApp transport failure may already
    // have delivered the message, so only explicit rate limiting retries.
    if (email && delivery.attempts < 4) return "pending";
  }
  return "failed";
}

export async function dispatchTicketDeliveries(bookingId?: string) {
  const { email, whatsapp } = deliveryCapabilities();
  if (!email && !whatsapp) return;
  const client = db();
  const { data, error } = await client.rpc("arena_claim_ticket_delivery", {
    p_booking: bookingId ?? null,
    p_email: email,
    p_whatsapp: whatsapp,
  });
  if (error) {
    console.error("Could not claim ticket delivery jobs");
    return;
  }
  await Promise.all(
    (data as Delivery[]).map(async (delivery) => {
      const state = await send(delivery);
      const { error } = await client
        .from("ticket_deliveries")
        .update({
          state,
          sent_at: state === "sent" ? new Date().toISOString() : null,
          failure_reason:
            state === "failed"
              ? "The provider did not confirm acceptance or the recipient details were unavailable."
              : null,
          claim_id: null,
          next_attempt_at: new Date(
            Date.now() + delivery.attempts * 120_000,
          ).toISOString(),
        })
        .eq("booking_id", delivery.booking_id)
        .eq("channel", delivery.channel)
        .eq("claim_id", delivery.claim_id);
      if (error) console.error("Could not record ticket delivery state");
    }),
  );
}
