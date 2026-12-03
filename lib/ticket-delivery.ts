import { summarizePayment } from "./booking-finance";
import { bookingEmail, deliveryTestEmail } from "./email-templates";
import { receiptLedger } from "./receipt-data";
import { createHash, createHmac } from "node:crypto";
import { recordOperation } from "./operation-diagnostics";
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
        whatsappToken &&
        /^\d+$/.test(phoneId) &&
        /^[a-z0-9_]+$/.test(template) &&
        /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language),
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

function whatsappTemplate(
  config: ReturnType<typeof ticketDeliveryConfig>,
  recipient: string,
  link: string,
) {
  return {
    messaging_product: "whatsapp",
    to: recipient.slice(1),
    type: "template",
    template: {
      name: config.template,
      language: { code: config.language },
      components: [
        { type: "body", parameters: [{ type: "text", text: link }] },
      ],
    },
  };
}

type SendResult = {
  state: "sent" | "failed" | "pending";
  reason?: string;
  http?: number;
};

async function send(delivery: Delivery): Promise<SendResult> {
  const config = ticketDeliveryConfig();
  const key = deliveryTrackingKey(delivery.reference);
  if (!key || delivery.tracking_hash.startsWith("deleted-"))
    return { state: "failed", reason: "The private link is unavailable." };
  const hash = createHash("sha256").update(key).digest("hex");
  if (hash !== delivery.tracking_hash) {
    const client = db();
    const alias = await client
      .from("bookings")
      .update({ delivery_tracking_hash: hash })
      .eq("id", delivery.booking_id)
      .eq("tracking_hash", delivery.tracking_hash)
      .eq("payment", "received")
      .is("delivery_tracking_hash", null);
    const { data } = await client
      .from("bookings")
      .select("id")
      .eq("id", delivery.booking_id)
      .eq("tracking_hash", delivery.tracking_hash)
      .eq("payment", "received")
      .eq("delivery_tracking_hash", hash)
      .maybeSingle();
    if (alias.error || !data)
      return {
        state: "failed",
        reason: "The private link could not be verified.",
      };
  }
  const link = config.origin + "/track#" + key;
  const email = delivery.channel === "email";
  if (
    (!email && !/^\+91[6-9]\d{9}$/.test(delivery.phone ?? "")) ||
    (email && !delivery.email)
  )
    return { state: "failed", reason: "Recipient details are unavailable." };
  let message;
  if (email) {
    const client = db();
    const [booking, ledger, ticket] = await Promise.all([
      client
        .from("bookings")
        .select(
          "reference,name,plan_name,starts_at,ends_at,total,base_price,discount,booking_mode,payment,status,offline_method,upi_reference",
        )
        .eq("id", delivery.booking_id)
        .maybeSingle(),
      receiptLedger(client, delivery.booking_id),
      client
        .from("gaming_tickets")
        .select("expires_at,redeemed_at")
        .eq("booking_id", delivery.booking_id)
        .maybeSingle(),
    ]);
    if (booking.error || ledger.error || ticket.error)
      return {
        state: delivery.attempts < 4 ? "pending" : "failed",
        reason: "Booking details could not be read.",
      };
    if (
      !booking.data ||
      booking.data.payment !== "received" ||
      ["cancelled", "expired", "rejected", "no-show"].includes(
        booking.data.status,
      )
    )
      return {
        state: "failed",
        reason: "The booking is no longer eligible for delivery.",
      };
    const available = Boolean(
      ticket.data &&
      !ticket.data.redeemed_at &&
      Date.parse(ticket.data.expires_at) > Date.now() &&
      Date.parse(booking.data.ends_at) > Date.now(),
    );
    message = bookingEmail(
      config.origin,
      key,
      booking.data,
      summarizePayment(booking.data, ledger.data ?? []),
      "confirmation",
      available,
    );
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
                ...message,
              }
            : whatsappTemplate(config, delivery.phone!, link),
        ),
      },
    );
    void response.body?.cancel().catch(() => {});
    if (response.ok) return { state: "sent", http: response.status };
    const retry =
      delivery.attempts < 4 &&
      (response.status === 429 || (email && response.status >= 500));
    return {
      state: retry ? "pending" : "failed",
      http: response.status,
      reason: "Provider rejected the request.",
    };
  } catch {
    // Email retries use the same provider idempotency key. WhatsApp delivery
    // cannot be safely retried after an ambiguous transport error.
    return {
      state: email && delivery.attempts < 4 ? "pending" : "failed",
      reason: "Provider response could not be confirmed.",
    };
  }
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
    await recordOperation(
      "delivery",
      "queue claim",
      "could not claim delivery jobs",
      error.code,
    );
    return;
  }
  await Promise.all(
    (data as Delivery[]).map(async (delivery) => {
      const { state, reason, http } = await send(delivery);
      if (reason)
        await recordOperation(
          "delivery",
          delivery.channel + " delivery",
          reason,
          http?.toString(),
        );
      const { error } = await client
        .from("ticket_deliveries")
        .update({
          state,
          sent_at: state === "sent" ? new Date().toISOString() : null,
          failure_reason: reason ?? null,
          provider_http_status: http ?? null,
          claim_id: null,
          next_attempt_at: new Date(
            Date.now() + delivery.attempts * 120_000,
          ).toISOString(),
        })
        .eq("booking_id", delivery.booking_id)
        .eq("channel", delivery.channel)
        .eq("claim_id", delivery.claim_id);
      if (error)
        await recordOperation(
          "delivery",
          "queue write",
          "could not record provider result",
          error.code,
        );
    }),
  );
}

export function deliverySettings() {
  const c = ticketDeliveryConfig();
  return {
    presence: {
      TICKET_DELIVERY_SIGNING_KEY: Boolean(c.key),
      RESEND_API_KEY: Boolean(c.resendKey),
      TICKET_EMAIL_FROM: Boolean(c.emailFrom),
      WHATSAPP_ACCESS_TOKEN: Boolean(c.whatsappToken),
      WHATSAPP_PHONE_NUMBER_ID: Boolean(c.phoneId),
      WHATSAPP_TICKET_TEMPLATE: Boolean(c.template),
      WHATSAPP_TICKET_LANGUAGE: Boolean(
        process.env.WHATSAPP_TICKET_LANGUAGE?.trim(),
      ),
    },
    signingReady: c.enabled,
    language: /^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(c.language)
      ? c.language
      : "Invalid language code",
    email: c.email,
    whatsapp: c.whatsapp,
  };
}

export async function deliveryProviderCheck(
  channel: "email" | "whatsapp",
  recipient?: string,
) {
  const c = ticketDeliveryConfig();
  if (!c[channel]) {
    const operationId = await recordOperation(
      "delivery",
      channel + " configuration",
      "required sender configuration is incomplete",
    );
    return { status: "Not configured", operationId };
  }
  const email = channel === "email";
  const whatsappUrl = "https://graph.facebook.com/v23.0/" + c.phoneId;
  const stage =
    channel + (recipient ? " administrator test" : " provider check");
  try {
    const url = email
      ? "https://api.resend.com/" + (recipient ? "emails" : "domains")
      : whatsappUrl + (recipient ? "/messages" : "?fields=id");
    const response = await fetch(url, {
      method: recipient ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(7500),
      headers: {
        Authorization: "Bearer " + (email ? c.resendKey : c.whatsappToken),
        "Content-Type": "application/json",
      },
      ...(recipient
        ? {
            body: JSON.stringify(
              email
                ? {
                    from: c.emailFrom,
                    to: [recipient],
                    ...deliveryTestEmail(
                      c.origin,
                      c.emailFrom ?? "",
                      new Date().toISOString(),
                    ),
                  }
                : whatsappTemplate(c, recipient, c.origin + "/contact"),
            ),
          }
        : {}),
    });
    void response.body?.cancel().catch(() => {});
    if (response.ok)
      return {
        status: recipient
          ? "Provider accepted the test message"
          : "Provider check passed",
        providerStatus: response.status,
      };
    if (email && !recipient && response.status === 403)
      return {
        status:
          "Provider reachable. A sending-only key can restrict domain checks. Use a consented test email to check sending.",
        providerStatus: response.status,
      };
    const operationId = await recordOperation(
      "delivery",
      stage,
      "provider rejected the request",
      String(response.status),
    );
    return {
      status: "Provider rejected the request",
      providerStatus: response.status,
      operationId,
    };
  } catch {
    const operationId = await recordOperation(
      "delivery",
      stage,
      "provider connection failed",
    );
    return { status: "Provider could not be reached", operationId };
  }
}
