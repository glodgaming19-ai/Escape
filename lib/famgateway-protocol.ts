import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const orderId = z.string().regex(/^fg_[a-zA-Z0-9]{6,40}$/);
const utr = z.string().regex(/^\d{12}$/);

export function rupeesToPaise(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const match = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(String(value));
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
}

export function expiryInIst(value: string) {
  const parts = /^(\d\d)-(\d\d)-(\d{4}) (\d\d:\d\d:\d\d)$/.exec(value);
  if (!parts) return null;
  const [, day, month, year, time] = parts;
  const date = new Date(`${year}-${month}-${day}T${time}+05:30`);
  if (!Number.isFinite(date.getTime())) return null;
  const local = new Date(date.getTime() + 330 * 60000).toISOString();
  return local.startsWith(`${year}-${month}-${day}T${time}.`)
    ? date.toISOString()
    : null;
}

export function validSignature(
  raw: string | Buffer,
  signature: string | null,
  key: string,
) {
  if (!signature || !/^[a-f0-9]{64}$/i.test(signature) || !key) return false;
  const expected = createHmac("sha256", key).update(raw).digest();
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

export const gatewayEvent = z.object({
  event: z.literal("payment.success"),
  status: z.literal("success"),
  order_id: orderId,
  utr,
  is_test: z.literal(false).optional(),
});

const testPaymentEvent = z
  .object({
    event: z.literal("payment.success"),
    status: z.literal("success"),
    is_test: z.literal(true),
    order_id: z.string().regex(/^TEST-[a-fA-F0-9]{13}$/),
    transaction_id: z.string().regex(/^TEST_TXN_[a-fA-F0-9]{13}$/),
    utr,
    amount: z.union([z.number(), z.string()]),
    payable_amount: z.union([z.number(), z.string()]),
    sender_name: z.string().trim().min(1).max(200),
  })
  .refine((event) => {
    const amount = rupeesToPaise(event.amount);
    return (
      amount !== null &&
      amount > 0 &&
      amount === rupeesToPaise(event.payable_amount)
    );
  });

export function readSignedGatewayEvent(
  raw: Buffer,
  signature: string | null,
  key: string,
) {
  if (!validSignature(raw, signature, key))
    return { kind: "invalid signature" } as const;
  let payload: unknown;
  try {
    payload = JSON.parse(raw.toString("utf8"));
  } catch {
    return { kind: "invalid event" } as const;
  }

  if (
    typeof payload === "object" &&
    payload !== null &&
    "is_test" in payload &&
    payload.is_test === true
  ) {
    return testPaymentEvent.safeParse(payload).success
      ? ({ kind: "test" } as const)
      : ({ kind: "invalid event" } as const);
  }
  const event = gatewayEvent.safeParse(payload);
  return event.success
    ? ({ kind: "live", event: event.data } as const)
    : ({ kind: "invalid event" } as const);
}

const orderEnvelope = z.object({
  status: z.literal("success"),
  data: z.record(z.unknown()),
});

export class CheckoutValidationError extends Error {}

export function safeCreateResponseStatus(payload: unknown) {
  if (!payload || typeof payload !== "object" || !("status" in payload))
    return "missing";
  if (payload.status === "success" || payload.status === "error")
    return payload.status;
  return "unexpected";
}

export function readCreatedOrderId(payload: unknown) {
  const parsed = orderEnvelope.safeParse(payload);
  if (!parsed.success) return null;
  return orderId.safeParse(parsed.data.data.order_id).data ?? null;
}

export function validateCreatedOrder(
  payload: unknown,
  amount: number,
  recipient: string,
  now = Date.now(),
) {
  const reject = (field: string): never => {
    throw new CheckoutValidationError(field);
  };
  const envelope = orderEnvelope.safeParse(payload);
  if (!envelope.success)
    return reject(
      envelope.error.issues[0]?.path[0] === "data" ? "data" : "status",
    );
  const { data } = envelope.data;
  const id = readCreatedOrderId(payload);
  if (!id) return reject("order_id");
  if (rupeesToPaise(data.amount) !== amount) reject("amount");
  if (rupeesToPaise(data.payable_amount) !== amount) reject("payable_amount");
  if (
    typeof data.upi_id !== "string" ||
    data.upi_id.toLowerCase() !== recipient
  )
    reject("upi_id");

  const until =
    typeof data.expires_at_ist === "string" && expiryInIst(data.expires_at_ist);
  if (!until) return reject("expires_at_ist format");
  const deadline = Date.parse(until);
  if (deadline <= now || deadline > now + 360000)
    reject("expires_at_ist window");

  const intent = data.upi_intent;
  if (
    typeof intent !== "string" ||
    intent.length > 2048 ||
    !intent.startsWith("upi://pay?")
  )
    return reject("upi_intent URL");
  let link: URL;
  try {
    link = new URL(intent);
  } catch {
    return reject("upi_intent URL");
  }
  if (
    link.protocol !== "upi:" ||
    link.host !== "pay" ||
    link.hash ||
    link.pathname
  )
    reject("upi_intent URL");
  for (const field of ["pa", "am", "cu", "tr", "tn"]) {
    const keys = [...link.searchParams.keys()].filter(
      (key) => key.toLowerCase() === field,
    );
    if (keys.length > 1 || keys.some((key) => key !== field))
      reject(`upi_intent ${field} ambiguity`);
  }
  if (link.searchParams.get("pa")?.toLowerCase() !== recipient)
    reject("upi_intent pa");
  if (rupeesToPaise(link.searchParams.get("am")) !== amount)
    reject("upi_intent am");
  if (link.searchParams.get("cu") !== "INR") reject("upi_intent cu");
  // The API reference uses tn alone. Other examples include both tn and tr.
  const reference = link.searchParams.get("tr");
  const note = link.searchParams.get("tn");
  if (reference !== null && reference !== id) reject("upi_intent tr");
  if (note !== null && note !== id) reject("upi_intent tn");
  if (reference === null && note === null) reject("upi_intent order reference");

  return { id, intent, until };
}

const statusDetails = z.object({
  order_id: orderId,
  amount: z.union([z.number(), z.string()]).optional(),
  payable_amount: z.union([z.number(), z.string()]).optional(),
  utr: utr.optional(),
});

export function readVerification(payload: unknown, expectedOrder: string) {
  const envelope = z
    .object({
      status: z.enum(["pending", "expired", "success"]),
      data: statusDetails.optional(),
    })
    .passthrough()
    .parse(payload);
  if (envelope.status !== "success")
    return { status: envelope.status } as const;
  const detail = envelope.data ?? statusDetails.parse(envelope);
  const amount = rupeesToPaise(detail.amount ?? detail.payable_amount);
  if (
    detail.order_id !== expectedOrder ||
    amount === null ||
    !detail.utr ||
    (detail.payable_amount != null &&
      rupeesToPaise(detail.payable_amount) !== amount)
  )
    throw Error("Could not verify order details.");
  return { status: "success" as const, amount, utr: detail.utr };
}

export class FamGatewayResponseError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("FamGateway request failed.");
    this.status = status;
  }
}

export async function famGatewayResponse(
  apiKey: string,
  path: string,
  body?: object,
  transport: typeof fetch = fetch,
) {
  return transport("https://famgateway.in" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "X-Api-Key": apiKey,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(6500),
  });
}

export async function famGatewayRequest(
  apiKey: string,
  path: string,
  body?: object,
  transport: typeof fetch = fetch,
) {
  const response = await famGatewayResponse(apiKey, path, body, transport);
  if (!response.ok) throw new FamGatewayResponseError(response.status);
  return response.json();
}
