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
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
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
      event.transaction_id === "TEST_TXN_" + event.order_id.slice(5) &&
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

export const orderResponse = z.object({
  status: z.literal("success"),
  data: z.object({
    order_id: orderId,
    amount: z.union([z.number(), z.string()]),
    payable_amount: z.union([z.number(), z.string()]),
    upi_id: z.string(),
    upi_intent: z.string(),
    expires_at_ist: z.string(),
  }),
});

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

export async function famGatewayRequest(
  apiKey: string,
  path: string,
  body?: object,
  transport: typeof fetch = fetch,
) {
  const request = await transport("https://famgateway.in" + path, {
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
  if (!request.ok) throw new FamGatewayResponseError(request.status);
  return await request.json();
}
