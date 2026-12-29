import { randomUUID } from "node:crypto";
import QRCode from "qrcode";
import { famGatewayAcceptingPayments } from "./famgateway";
import { db, localMode } from "./db";
import { famGatewayConfig } from "./famgateway-config";
import {
  CheckoutValidationError,
  famGatewayResponse,
  orderTiming,
  type OrderTiming,
  readCreatedOrderId,
  safeCreateResponseStatus,
  validateCreatedOrder,
} from "./famgateway-protocol";

export function checkoutMode() {
  if (localMode()) return "test" as const;
  return famGatewayAcceptingPayments()
    ? ("gateway" as const)
    : ("none" as const);
}

export function testPaymentInstructions() {
  return localMode() ? { mode: "test" as const, uri: null, qr: null } : null;
}

export async function gatewayInstructions(intent: string, payable: number) {
  const qr = await QRCode.toDataURL(intent, { width: 240, margin: 2 });
  return {
    mode: "gateway" as const,
    uri: intent,
    qr,
    payable,
    serverTime: Date.now(),
  };
}

type CheckoutTarget =
  | { purpose: "booking"; id: string; amount: number }
  | { purpose: "extension"; id: string; amount: number };

function checkoutErrorMessage(
  target: CheckoutTarget,
  order: string | null,
  mayExist: boolean,
  released: boolean,
) {
  const name = target.purpose === "booking" ? "checkout" : "extension checkout";
  const retry = released
    ? "You can retry now."
    : "Wait for the slot hold to expire before retrying, or contact Escape.";
  const guidance = `If you already paid, contact Escape before retrying. If you did not pay, ${released ? "you can retry now." : "wait for the slot hold to expire or contact Escape."}`;
  if (order)
    return `FamGateway created an order, but Escape could not open ${name}. ${guidance}`;
  if (mayExist)
    return `Escape could not confirm whether FamGateway created an order. ${guidance}`;
  return `Escape could not open ${name}. ${retry}`;
}

export async function initializeGatewayCheckout(target: CheckoutTarget) {
  const client = db();
  const attempt = randomUUID();
  let stage = "attempt persistence";
  let httpStatus: number | null = null;
  let responseStatus: ReturnType<typeof safeCreateResponseStatus> | null = null;
  let orderId: string | null = null;
  let timing: OrderTiming | null = null;
  let mayExist = false;
  let savedAttempt = false;
  let ready:
    | {
        until: string;
        checkout: Awaited<ReturnType<typeof gatewayInstructions>> | null;
      }
    | undefined;

  try {
    const inserted = await client.from("gateway_checkout_attempts").insert({
      id: attempt,
      purpose: target.purpose,
      target_id: target.id,
      amount: target.amount,
    });
    if (inserted.error) throw Error("attempt_insert_failed");
    savedAttempt = true;

    stage = "hold preparation";
    if (target.purpose === "booking") {
      const prep = await client.rpc("arena_gateway_prepare", {
        p_id: target.id,
      });
      if (prep.error) throw Error("booking_hold_prepare_failed");
    }
    stage = "gateway configuration";
    const config = famGatewayConfig();
    if (!config.liveEnabled || !config.configured || !config.callbackUrl)
      throw Error("gateway_disabled");

    stage = "request marker persistence";
    const marker = await client
      .from("gateway_checkout_attempts")
      .update({ stage: "order request" })
      .eq("id", attempt)
      .eq("state", "starting")
      .select("id")
      .single();
    if (marker.error) throw Error("request_marker_failed");

    stage = "provider request";
    mayExist = true;
    const requestStartedAt = Date.now();
    const response = await famGatewayResponse(
      config.apiKey,
      "/api/create-order",
      {
        amount: target.amount / 100,
        webhook_url: config.callbackUrl,
      },
    );
    httpStatus = response.status;
    stage = "provider HTTP response";
    if (!response.ok) {
      if ([400, 401, 403, 429].includes(httpStatus)) mayExist = false;
      void response.body?.cancel().catch(() => {});
      throw Error("provider_http_error");
    }

    stage = "provider JSON";
    const payload: unknown = await response.json();
    responseStatus = safeCreateResponseStatus(payload);
    orderId = readCreatedOrderId(payload);
    const validationTime = Date.now();
    if (orderId) {
      timing = orderTiming(payload, validationTime, requestStartedAt);
      stage = "provider order persistence";
      const identified = await client
        .from("gateway_checkout_attempts")
        .update({
          state: "identified",
          stage: "order identified",
          provider_http_status: httpStatus,
          provider_response_status: responseStatus,
          provider_order_id: orderId,
          order_timing: timing,
        })
        .eq("id", attempt)
        .eq("state", "starting")
        .select("id")
        .single();
      if (identified.error) throw Error("order_id_persistence_failed");
    }

    stage = "response validation";
    const order = validateCreatedOrder(
      payload,
      target.amount,
      config.recipient,
      validationTime,
      requestStartedAt,
    );
    stage = "QR generation";
    const checkout =
      target.purpose === "booking"
        ? await gatewayInstructions(order.intent, order.payable)
        : null;
    ready = { until: order.until, checkout };

    stage = "order attachment";
    const attached = await client.rpc("arena_checkout_attach", {
      p_attempt: attempt,
      p_expiry: order.until,
      p_intent: order.intent,
      p_payable: order.payable,
    });
    if (attached.error) {
      const rejection =
        attached.error.code === "P4101"
          ? "Provider expiration elapsed before database attachment"
          : attached.error.code === "P4102"
            ? "Provider expiration exceeds the database clock window"
            : null;
      if (timing && rejection) {
        timing = { ...timing, rejection };
        // Keep the database reason alongside the original server measurement.
        await client
          .from("gateway_checkout_attempts")
          .update({ order_timing: timing })
          .eq("id", attempt);
        throw new CheckoutValidationError("expires_at_ist attachment");
      }
      throw Error("order_attach_failed");
    }
    return { ok: true as const, ...ready };
  } catch (error) {
    const validation =
      error instanceof CheckoutValidationError ? error.message : null;
    // Persist and log fixed labels only. Exceptions and provider response bodies may contain secrets.
    const code = validation
      ? "validation_failed"
      : ((
          {
            "attempt persistence": "attempt_insert_failed",
            "hold preparation": "hold_prepare_failed",
            "gateway configuration": "gateway_disabled",
            "request marker persistence": "request_marker_failed",
            "provider request": "provider_transport_error",
            "provider HTTP response": "provider_http_error",
            "provider JSON": "invalid_provider_json",
            "provider order persistence": "order_id_persistence_failed",
            "QR generation": "qr_generation_failed",
            "order attachment": "order_attach_failed",
          } as Record<string, string>
        )[stage] ?? "unexpected_checkout_error");

    let released = false;
    try {
      if (savedAttempt) {
        const failed = await client.rpc("arena_checkout_fail", {
          p_attempt: attempt,
          p_order: orderId,
          p_status: httpStatus,
          p_response: responseStatus,
          p_stage: stage,
          p_field: validation,
          p_code: code,
          p_may_exist: mayExist,
        });
        if (!failed.error && failed.data === "attached" && ready)
          return { ok: true as const, ...ready };
        released = !failed.error && failed.data !== "attached";
      } else if (target.purpose === "booking") {
        const result = await client.rpc("arena_gateway_failed", {
          p_id: target.id,
        });
        released = !result.error;
      } else {
        const result = await client
          .from("extension_requests")
          .update({ expires_at: new Date().toISOString() })
          .eq("id", target.id)
          .eq("state", "pending");
        if (!result.error)
          released = !(await client.rpc("arena_expire_extensions")).error;
      }
    } catch {}
    console.error("FamGateway checkout initialization failed", {
      attempt,
      purpose: target.purpose,
      stage,
      httpStatus,
      responseStatus,
      validation,
      timing,
      code,
      holdReleased: released,
    });
    return {
      ok: false as const,
      message: checkoutErrorMessage(target, orderId, mayExist, released),
    };
  }
}
