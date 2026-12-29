import { randomBytes } from "node:crypto";
import { z } from "zod";
import { diagnostic } from "../lib/owner-gateway-check";
import { famGatewayConfig } from "../lib/famgateway-config";
import { productionSite } from "../lib/site";
import { check, type Config } from "./config";
import { hash, replay, type State } from "./engine";
import { ps5 } from "./catalog";
import { verify } from "./gateway";

const mailbox = z.string().trim().email().max(200).toLowerCase();
const emailHash = (value: unknown) =>
  hash("private-checkout:" + mailbox.parse(value));

// Fail closed on missing records, a transport error, an unresolved debit or a
// pending provider order. A local deadline alone never clears the earlier order.
export async function priorPayment(transport?: typeof fetch) {
  const old = await diagnostic();
  const config = famGatewayConfig();
  check(
    old?.provider_id &&
      old.deadline &&
      config.configured &&
      config.origin === productionSite &&
      process.env.VERCEL_ENV === "production",
    "Cannot verify the earlier payment. Keep checkout closed.",
  );
  if (old.verified_at && old.utr && old.transaction_id) return "verified";
  check(
    !old.utr && !old.transaction_id,
    "The earlier payment is awaiting verification.",
  );
  try {
    const proof = await verify(
      {
        id: old.provider_id,
        state: "pending",
        amount: 100,
        started: 0,
        recipient: config.recipient,
      },
      config.apiKey,
      undefined,
      transport,
    );
    if (proof.status === "expired" && Date.now() >= old.deadline)
      return "expired";
  } catch {
    check(
      false,
      "FamGateway could not verify the earlier order. Check Transactions and the receiving account.",
    );
  }
  check(
    false,
    "Earlier payment pending or credited. Reconcile it before continuing.",
  );
}

export function privateMode(s: State) {
  check(
    s.revision >= 0 &&
      process.env.VERCEL_ENV === "production" &&
      process.env.RENTAL_BOOKINGS_ENABLED === "false" &&
      s.config.settings.paused &&
      !s.config.settings.maintenance &&
      !s.config.settings.manualFallback,
    "Private checkout requires production, paused public bookings, manual payments off and maintenance off.",
  );
}

export function issuePackage(
  s: State,
  data: unknown,
  prior: string,
  now: number,
) {
  privateMode(s);
  const input = z
    .object({
      title: z.string().trim().min(1).max(48),
      email: mailbox,
      approved: z.literal(true),
      prior: z.enum(["verified", "expired"]),
    })
    .parse(data);
  check(
    input.prior === prior,
    "The previous order status changed. Review it again.",
  );
  check(
    !s.config.privateOffer?.order &&
      !s.orders.some((o) => o.product === "PRIVATE_TEST"),
    "A test order already exists. Check Orders.",
  );
  const token = randomBytes(32).toString("hex");
  s.config.privateOffer = {
    title: input.title,
    digest: hash(token),
    emailHash: emailHash(input.email),
    until: now + 3600000,
    prior,
  };
  return productionSite + "/rent#test=" + token;
}

// Project a non-fulfillable package for just this request. Never commit this
// temporary catalogue, virtual handover or unpaused setting to rental_control.
export function privateState(
  s: State,
  d: Record<string, any>,
  now: number,
): State {
  privateMode(s);
  const offer = s.config.privateOffer;
  check(
    offer &&
      typeof d.invite === "string" &&
      /^[a-f0-9]{64}$/.test(d.invite) &&
      hash(d.invite) === offer.digest &&
      offer.until > now,
    "This private link is invalid or expired.",
  );
  const retry =
    d.action === "order" && offer.order && replay(s, d)?.id === offer.order;
  check(
    retry ||
      (!offer.order && !s.orders.some((o) => o.product === "PRIVATE_TEST")),
    "This test link was used. Resume the existing checkout or use Track.",
  );
  if (d.action === "checkoutCode" || d.action === "order")
    check(
      emailHash(d.action === "order" ? d.customer?.email : d.email) ===
        offer.emailHash,
      "Use the email address invited by Escape.",
    );
  if (d.action === "calendar" || d.action === "order") {
    check(
      d.product === "PRIVATE_TEST" &&
        d.days === 1 &&
        !d.coupon &&
        !d.addons?.length &&
        !d.monitor &&
        !d.gamesRequested,
      "Only the private one-day test package is eligible.",
    );
    if (d.action === "order")
      check(
        d.expected === 100 && d.paymentMode === "automatic",
        "Test checkout requires exactly ₹1 by FamGateway.",
      );
  }
  const c = s.config;
  const config: Config = {
    ...c,
    products: [
      {
        ...ps5,
        id: "PRIVATE_TEST",
        name: "TEST · " + offer.title,
        description: "Real ₹1 UPI test. No equipment or delivery.",
        specs: "Payment verification only",
        conditions: "Test dates are illustrative. No physical rental.",
        kit: "",
        plans: [{ name: "1 day · test only", price: 100 }],
      },
    ],
    inventory: [],
    suppliers: [],
    coupons: [],
    addons: [],
    slides: [],
    settings: { ...c.settings, maxDays: 1, paused: false },
  };
  return { ...s, config };
}
