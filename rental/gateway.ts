import { get } from "node:https";
import { z } from "zod";
import { famGatewayConfig } from "../lib/famgateway-config";
import { productionSite } from "../lib/site";
import {
  famGatewayResponse,
  readCreatedOrderId,
  validateCreatedOrder,
  readVerificationResponse,
  rupeesToPaise,
  readSignedGatewayEvent,
  CheckoutValidationError,
} from "../lib/famgateway-protocol";
import { allocate, type Order, type State } from "./engine";
import { check } from "./config";
import { charge } from "./ledger";

export type Attempt = {
  state: "creating" | "pending" | "unknown" | "expired" | "review" | "paid";
  amount: number;
  started: number;
  id?: string;
  deadline?: number;
  intent?: string;
  transaction?: string;
  utr?: string;
  reason?: string;
  received?: number;
  signedAt?: number;
  receiptMail?: "accepted" | "failed";
  recipient?: string;
};
export function enabled(env: NodeJS.ProcessEnv = process.env) {
  const c = famGatewayConfig(env);
  return (
    env.VERCEL_ENV === "production" &&
    env.RENTAL_FAMGATEWAY_ENABLED === "true" &&
    c.configured &&
    c.liveEnabled &&
    c.origin === productionSite
  );
}
export const hosted = (id: string) =>
  "https://famgateway.in/pay.php?order_id=" + id;

export function reserve(o: Order, now: number) {
  const amount = charge(o) + o.deposit;
  check(
    amount > 0 && o.expires >= now + 11 * 60000,
    "Choose a later handover or contact Escape. Checkout needs an eleven-minute hold.",
  );
  o.gateway = { amount, started: now, state: "creating" };
  o.expires = now + 11 * 60000;
  o.history.push({ event: "UPI checkout requested", at: now });
}

// Only the winner of the first durable hold may invoke this non-idempotent POST.
export async function openSession(
  attempt: Attempt,
  config: ReturnType<typeof famGatewayConfig>,
  transport: typeof fetch = fetch,
  clock = Date.now,
): Promise<Attempt> {
  let id: string | undefined;
  let status: number | undefined;
  try {
    const start = clock();
    const res = await famGatewayResponse(
      config.apiKey,
      "/api/create-order",
      {
        amount: attempt.amount / 100,
        webhook_url: config.callbackUrl,
        redirect_url: config.origin + "/payment",
      },
      transport,
    );
    status = res.status;
    const payload = await res.json();
    id = readCreatedOrderId(payload) ?? undefined;
    if (status !== 200) throw Error();
    const result = validateCreatedOrder(
      payload,
      attempt.amount,
      config.recipient,
      clock(),
      start,
    );
    if (result.payable !== attempt.amount)
      throw new CheckoutValidationError("adjusted payable amount");
    if (payload.data.checkout_url !== hosted(result.id))
      throw new CheckoutValidationError("checkout_url");
    const deadline = Date.parse(result.until);
    if (deadline > attempt.started + 11 * 60000)
      throw new CheckoutValidationError("reservation window");
    return {
      ...attempt,
      state: "pending",
      id: result.id,
      recipient: config.recipient,
      intent: result.intent,
      deadline,
    };
  } catch (e) {
    const reason =
      e instanceof CheckoutValidationError ? e.message : "unconfirmed creation";
    console.warn("Rental gateway creation", { status, reason });
    return { ...attempt, id, state: id ? "review" : "unknown", reason };
  }
}

const txn = z.string().regex(/^[A-Za-z0-9_-]{1,100}$/);
export function signedNotice(
  raw: Buffer,
  signature: string | null,
  key: string,
) {
  const event = readSignedGatewayEvent(raw, signature, key);
  if (event.kind !== "live") return event;
  const body = JSON.parse(raw.toString("utf8"));
  const transaction = txn.safeParse(body.transaction_id);
  const amount = rupeesToPaise(body.amount);
  if (
    !transaction.success ||
    !amount ||
    amount !== rupeesToPaise(body.payable_amount) ||
    (body.currency !== undefined && body.currency !== "INR")
  )
    return { kind: "invalid event" } as const;
  return {
    kind: "live",
    id: event.event.order_id,
    utr: event.event.utr,
    transaction: transaction.data,
    amount,
  } as const;
}
type Notice = Extract<ReturnType<typeof signedNotice>, { kind: "live" }>;
export type Proof =
  | { status: "expired" | "pending" }
  | { status: "success"; utr: string; transaction: string; amount: number };
export function proof(
  payload: unknown,
  status: number,
  g: Attempt,
  notice?: Notice,
): Proof {
  check(g.id, "Missing payment order.");
  check(
    status === 200 || status === 408,
    "Verification temporarily unavailable.",
  );
  const v = readVerificationResponse(payload, g.id, status);
  if (v.status !== "success") {
    const result = z.record(z.string(), z.unknown()).parse(payload);
    if (v.status === "expired" && status !== 408)
      check(
        (result.data as { order_id?: string } | undefined)?.order_id === g.id ||
          result.order_id === g.id,
        "Missing expiry reference.",
      );
    return { status: v.status };
  }
  const envelope = z.record(z.string(), z.unknown()).parse(payload);
  const d = z.record(z.string(), z.unknown()).parse(envelope.data ?? envelope);
  const transaction = txn.parse(d.transaction_id ?? notice?.transaction);
  check(
    [envelope, d].every(
      (item) =>
        (item.status === undefined || item.status === "success") &&
        (item.is_test === undefined || item.is_test === false) &&
        (item.currency === undefined || item.currency === "INR") &&
        (item.upi_id === undefined ||
          (typeof item.upi_id === "string" &&
            item.upi_id.toLowerCase() === g.recipient)) &&
        (item.utr === undefined || item.utr === v.utr) &&
        (item.transaction_id === undefined ||
          item.transaction_id === transaction) &&
        (item.order_id === undefined || item.order_id === g.id) &&
        (item.amount === undefined ||
          rupeesToPaise(item.amount) === g.amount) &&
        (item.payable_amount === undefined ||
          rupeesToPaise(item.payable_amount) === g.amount),
    ),
    "Unexpected payment details.",
  );
  check(
    !notice ||
      (notice.id === g.id &&
        notice.amount === g.amount &&
        notice.utr === v.utr &&
        notice.transaction === transaction),
    "Payment notification mismatch.",
  );
  return { status: "success", transaction, amount: g.amount, utr: v.utr };
}

// Use V1's header authentication with V2's bounded, server-only transport.
// Never forward redirects or put the URL, response, or transport error in logs.
const privateGet: typeof fetch = async (input, init) => {
  check(
    process.env.VERCEL_ENV === "production",
    "Gateway verification unavailable outside production.",
  );
  // Avoid Next fetch instrumentation and its request URL cache/debug metadata.
  return new Promise<Response>((resolve, reject) => {
    const fail = () => reject(Error("Verification unavailable"));
    const req = get(
      String(input),
      {
        signal: AbortSignal.timeout(6500),
        headers: { "X-Api-Key": new Headers(init?.headers).get("X-Api-Key")! },
      },
      (res) => {
        let size = 0;
        const chunks: Buffer[] = [];
        res.on("data", (part: Buffer) => {
          size += part.length;
          if (size > 65536) {
            res.destroy();
            fail();
            return;
          }
          chunks.push(part);
        });
        res.on("error", fail);
        res.on("end", () => {
          if (res.statusCode !== 200 && res.statusCode !== 408) return fail();
          resolve(
            new Response(Buffer.concat(chunks).toString(), {
              status: res.statusCode,
            }),
          );
        });
      },
    );
    req.on("error", fail);
  });
};
export async function verify(
  g: Attempt,
  apiKey: string,
  notice?: Notice,
  transport: typeof fetch = privateGet,
) {
  check(g.id && apiKey, "Missing payment configuration.");
  const res = await famGatewayResponse(
    apiKey,
    "/api/verify-order.php?" + new URLSearchParams({ order_id: g.id }),
    undefined,
    transport,
  );
  return proof(await res.json(), res.status, g, notice);
}

export function applyProof(s: State, o: Order, v: Proof, now: number) {
  const g = o.gateway!;
  if (g.utr || v.status === "pending") return false;
  if (v.status === "expired") {
    if (g.state !== "pending") return false;
    o.status = "Expired";
    o.expires = 0;
    g.state = "expired";
    delete g.intent;
    o.history.push({ at: now, event: "Payment expired" });
    return true;
  }
  if (v.status !== "success") return false;
  check(
    v.amount === g.amount &&
      !s.orders.some(
        (x) =>
          x.id !== o.id &&
          (x.gateway?.utr === v.utr ||
            x.gateway?.transaction?.toLowerCase() ===
              v.transaction.toLowerCase()),
      ),
    "Duplicate or incorrect receipt.",
  );
  g.utr = v.utr;
  g.transaction = v.transaction;
  g.received = now;
  delete g.intent;
  if (
    g.state !== "pending" ||
    !g.deadline ||
    now >= g.deadline ||
    now >= o.expires ||
    now >= o.start ||
    o.status !== "Pending Approval" ||
    charge(o) + o.deposit !== g.amount ||
    o.payments.length ||
    (!s.config.settings.gtaVerified && o.product === "PS5") ||
    !allocate(s, o.kinds, o.start, o.end, now, o.id, o.units)
  ) {
    g.state = "review";
    g.reason = "Settlement outside approved hold";
    if (o.status === "Pending Approval") o.status = "Expired";
    o.history.push({
      at: now,
      event: "Payment received • reconciliation required",
    });
    return true;
  }
  for (const type of ["Rental", "Deposit"]) {
    const amount = type === "Rental" ? charge(o) : o.deposit;
    if (amount)
      o.payments.push({
        amount,
        type: o.product === "PRIVATE_TEST" ? "Test payment" : type,
        method: "FamGateway UPI",
        verified: true,
        at: now,
        reference: "fg:" + v.utr + ":" + type,
        evidence: "",
      });
  }
  g.state = "paid";
  o.status = "Confirmed";
  o.expires = 0;
  o.invoice ||= "INV-" + o.id;
  o.history.push(
    { at: now, event: "Payment verified" },
    { at: now, event: "Confirmed" },
  );
  return true;
}
