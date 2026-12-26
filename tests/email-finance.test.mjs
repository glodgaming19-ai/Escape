import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith("./") &&
      context.parentURL?.includes("/lib/") &&
      !specifier.endsWith(".ts")
    )
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { summarizePayment } = await import("../lib/booking-finance.ts");
const { bookingEmail, verificationEmail, deliveryTestEmail } =
  await import("../lib/email-templates.ts");
hooks.deregister();

const origin = "https://escapearena.in";
const key = "a".repeat(64);
const booking = {
  reference: "ESC-EXAMPLE",
  name: "Aarav <script>alert(1)</script>",
  plan_name: "PS5 & more",
  starts_at: "2026-12-23T13:30:00+05:30",
  ends_at: "2026-12-23T14:30:00+05:30",
  payment: "received",
  status: "confirmed",
  total: 4900,
};
const row = {
  amount: 4900,
  created_at: "2026-12-20T12:00:00Z",
  offline_method: null,
  gateway_orders: null,
};

test("receipt evidence separates a booking total, gateway transfer and recorded refund", () => {
  const source = {
    ...row,
    gateway_orders: {
      state: "verified",
      amount: 4900,
      payable_amount: 4907,
      transaction_ref: "123456789012",
      verified_at: "2026-12-20T12:01:00Z",
    },
  };
  const payment = summarizePayment({ ...booking, payment: "refunded" }, [
    source,
    { ...row, amount: -4900 },
  ]);
  assert.equal(payment.received, 4907);
  assert.equal(payment.routingAdjustment, 7);
  assert.equal(payment.refund, 4900);
  assert.equal(payment.outstanding, null);
  assert.equal(payment.method, "UPI via FamGateway");
  assert.equal(payment.reference, "123456789012");
  assert.equal(payment.confirmedAt, source.gateway_orders.verified_at);
  assert.equal(summarizePayment(booking, []).received, null);
  assert.equal(
    summarizePayment(booking, [{ ...row, offline_method: "cash" }]).method,
    "Cash",
  );
  assert.equal(
    summarizePayment({ ...booking, payment: "unpaid" }, []).outstanding,
    4900,
  );
});

test("booking email escapes customer data and complimentary copy does not imply a transfer", () => {
  const free = { ...booking, total: 0, base_price: 4900, discount: 4900 };
  const message = bookingEmail(origin, key, free, summarizePayment(free, []));
  assert.match(message.html, /Aarav &lt;script&gt;/);
  assert.doesNotMatch(message.html, /<script>/);
  assert.match(message.html, /\/track\?view=invoice#[a-f0-9]{64}/);
  assert.match(message.text, /No payment required/);
  assert.match(message.text, /Discount/);
  assert.doesNotMatch(message.text, /Amount received/);
  const pending = { ...booking, payment: "unpaid" };
  const draft = bookingEmail(
    origin,
    key,
    pending,
    summarizePayment(pending, []),
  );
  assert.doesNotMatch(draft.subject, /Confirmed/);
  assert.doesNotMatch(draft.text, /Download Gaming Pass/);
  assert.throws(() =>
    bookingEmail(origin, "bad", free, summarizePayment(free, [])),
  );
});

test("OTP and test messages contain HTML and plain text with no secrets in subjects or links", () => {
  const otp = verificationEmail(origin, "482719");
  assert.match(otp.text, /482719/);
  assert.match(otp.html, /482 719/);
  assert.match(otp.text, /10 minutes/);
  assert.doesNotMatch(otp.subject, /482719/);
  assert.doesNotMatch(otp.html, /href="[^"]*482719/);
  assert.doesNotMatch(otp.text, /Booking reference/);
  const testMail = deliveryTestEmail(
    origin,
    "Escape <tickets@tickets.escapearena.in>",
    "2026-12-03T14:00:00Z",
  );
  assert.match(testMail.html, /escape-ticket-logo\.png/);
  assert.match(testMail.text, /Sending domain: tickets\.escapearena\.in/);
  assert.match(testMail.text, /No booking or payment was created/);
});
