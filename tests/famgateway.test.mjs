import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  expiryInIst,
  famGatewayRequest,
  gatewayEvent,
  CheckoutValidationError,
  readCreatedOrderId,
  validateCreatedOrder,
  readVerification,
  readVerificationResponse,
  orderTiming,
  rupeesToPaise,
  validSignature,
} from "../lib/famgateway-protocol.ts";

test("FamGateway's published order, verification and HMAC contracts", () => {
  const key = "mock-famgateway-key";
  const event = {
    event: "payment.success",
    status: "success",
    order_id: "fg_DYCBZH5D",
    utr: "420987654321",
    amount: 499.0,
  };
  const raw = JSON.stringify(event);
  const signature = createHmac("sha256", key).update(raw).digest("hex");
  assert.equal(validSignature(raw, signature, key), true);
  assert.equal(validSignature(raw + " ", signature, key), false);
  assert.equal(validSignature(raw, null, key), false);
  assert.equal(validSignature(raw, "00", key), false);
  assert.equal(gatewayEvent.parse(event).order_id, "fg_DYCBZH5D");
  assert.equal(expiryInIst("08-09-2026 09:20:20"), "2026-09-08T03:50:20.000Z");
  assert.equal(rupeesToPaise("49.25"), 4925);
  assert.equal(rupeesToPaise("49.255"), null);
  assert.deepEqual(readVerification(event, event.order_id), {
    status: "success",
    amount: 49900,
    payable: null,
    utr: event.utr,
  });
  assert.deepEqual(
    readVerification(
      { status: "success", data: { ...event, payable_amount: "499.00" } },
      event.order_id,
    ),
    { status: "success", amount: 49900, payable: 49900, utr: event.utr },
  );
  assert.deepEqual(readVerification({ status: "pending" }, event.order_id), {
    status: "pending",
  });
  assert.throws(() => readVerification(event, "fg_ANOTHER1"));
  assert.throws(() =>
    readVerification(
      { status: "success", data: { ...event, payable_amount: "498.111" } },
      event.order_id,
    ),
  );
});

test("authenticated order creation and verification use the documented endpoints without query-string keys", async () => {
  const calls = [];
  const transport = async (url, options) => {
    calls.push({ url, options });
    return Response.json({
      status: options.method === "POST" ? "success" : "pending",
    });
  };
  await famGatewayRequest(
    "mock-key",
    "/api/create-order",
    { amount: 89, webhook_url: "https://arena.example/api/famgateway/webhook" },
    transport,
  );
  await famGatewayRequest(
    "mock-key",
    "/api/verify-order.php?order_id=fg_TEST0001",
    undefined,
    transport,
  );
  assert.deepEqual(
    calls.map((c) => [c.url, c.options.method]),
    [
      ["https://famgateway.in/api/create-order", "POST"],
      [
        "https://famgateway.in/api/verify-order.php?order_id=fg_TEST0001",
        "GET",
      ],
    ],
  );
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    amount: 89,
    webhook_url: "https://arena.example/api/famgateway/webhook",
  });
  assert.equal(calls[1].options.headers["X-Api-Key"], "mock-key");
  assert.equal(calls[0].options.redirect, "error");
});

// FamGateway's API reference checkout example uses tn and omits tr.
// https://famgateway.in/docs/api-reference.php
const published = {
  status: "success",
  data: {
    order_id: "fg_7VQ9W2AC",
    amount: "50.00",
    payable_amount: "50.00",
    upi_id: "yourname@fam",
    qr_url: "https://famgateway.in/api/qr-image.php?order_id=fg_7VQ9W2AC",
    checkout_url: "https://famgateway.in/pay.php?order_id=fg_7VQ9W2AC",
    upi_intent:
      "upi://pay?pa=yourname@fam&pn=FamPay&tn=fg_7VQ9W2AC&am=50.00&cu=INR",
    created_at_ist: "01-10-2026 17:15:00",
    expires_at_ist: "01-10-2026 17:20:00",
  },
};
const now = Date.parse("2026-10-01T11:45:00Z");
const parse = (data = {}) =>
  validateCreatedOrder(
    { ...published, data: { ...published.data, ...data } },
    5000,
    "yourname@fam",
    now,
  );

test("FamGateway's tn-only checkout and its tr/tn checkout both validate", () => {
  assert.deepEqual(parse(), {
    id: published.data.order_id,
    intent: published.data.upi_intent,
    until: "2026-10-01T11:50:00.000Z",
    payable: 5000,
  });
  assert.equal(
    parse({ upi_intent: published.data.upi_intent + "&tr=fg_7VQ9W2AC" }).id,
    published.data.order_id,
  );
  assert.equal(
    validateCreatedOrder(
      {
        status: "success",
        data: {
          ...published.data,
          amount: 1,
          payable_amount: "1.00",
          upi_intent: published.data.upi_intent.replace("am=50.00", "am=1.00"),
        },
      },
      100,
      "yourname@fam",
      now,
    ).id,
    published.data.order_id,
  );
});

test("malformed orders report a sanitized field and preserve their valid provider ID", () => {
  const intent = published.data.upi_intent;
  for (const [data, expected] of [
    [{ order_id: "bad" }, "order_id"],
    [{ amount: "1.00" }, "amount"],
    [{ payable_amount: "49.99" }, "payable_amount"],
    [{ payable_amount: "51.00" }, "payable_amount"],
    [{ payable_amount: "50.01" }, "upi_intent am"],
    [{ upi_id: "other@fam" }, "upi_id"],
    [{ expires_at_ist: "31-02-2026 17:20:00" }, "expires_at_ist format"],
    [{ expires_at_ist: "01-10-2026 17:14:00" }, "expires_at_ist window"],
    [{ expires_at_ist: "01-10-2026 17:25:01" }, "expires_at_ist window"],
    [{ upi_intent: "https://evil.example" }, "upi_intent URL"],
    [
      { upi_intent: intent.replace("yourname@fam", "other@fam") },
      "upi_intent pa",
    ],
    [{ upi_intent: intent.replace("am=50.00", "am=1.00") }, "upi_intent am"],
    [{ upi_intent: intent.replace("INR", "USD") }, "upi_intent cu"],
    [{ upi_intent: intent + "&tr=fg_WRONGNUM" }, "upi_intent tr"],
    [
      {
        upi_intent:
          intent.replace("tn=fg_7VQ9W2AC", "tn=fg_WRONGNUM") +
          "&tr=fg_7VQ9W2AC",
      },
      "upi_intent tn",
    ],
    [
      { upi_intent: intent.replace("&tn=fg_7VQ9W2AC", "") },
      "upi_intent order reference",
    ],
    [{ upi_intent: intent + "&%70a=other@fam" }, "upi_intent pa ambiguity"],
  ]) {
    assert.throws(() => parse(data), { name: "Error", message: expected });
  }
  assert.throws(
    () =>
      validateCreatedOrder(
        { status: "error", message: "private response" },
        5000,
        "yourname@fam",
        now,
      ),
    CheckoutValidationError,
  );
  assert.equal(
    readCreatedOrderId({
      ...published,
      data: { ...published.data, upi_intent: null },
    }),
    published.data.order_id,
  );
});

const withTimes = (created, expires) => ({
  ...published,
  data: { ...published.data, created_at_ist: created, expires_at_ist: expires },
});
const validateTime = (payload, at = now, requestStartedAt = at) =>
  validateCreatedOrder(payload, 5000, "yourname@fam", at, requestStartedAt);

test("five- and ten-minute IST deadlines convert to UTC across IST midnight", () => {
  assert.equal(orderTiming(published, now).lifetimeSeconds, 300);
  const ten = withTimes("01-10-2026 17:15:00", "01-10-2026 17:25:00");
  assert.equal(validateTime(ten).until, "2026-10-01T11:55:00.000Z");
  assert.deepEqual(orderTiming(ten, now), {
    providerCreatedIst: "01-10-2026 17:15:00",
    providerExpiresIst: "01-10-2026 17:25:00",
    expiresUtc: "2026-10-01T11:55:00.000Z",
    checkoutExpiresUtc: "2026-10-01T11:55:00.000Z",
    serverUtc: "2026-10-01T11:45:00.000Z",
    remainingSeconds: 600,
    lifetimeSeconds: 600,
    rejection: null,
  });
  const rollover = withTimes("31-12-2026 23:55:00", "01-01-2027 00:05:00");
  const before = Date.parse("2026-12-31T18:25:00Z");
  assert.equal(
    validateTime(rollover, before).until,
    "2026-12-31T18:35:00.000Z",
  );
  assert.equal(orderTiming(rollover, before).lifetimeSeconds, 600);
  const utcMidnight = withTimes("01-01-2027 05:25:00", "01-01-2027 05:35:00");
  assert.equal(
    validateTime(utcMidnight, Date.parse("2026-12-31T23:55:00Z")).until,
    "2027-01-01T00:05:00.000Z",
  );
});

test("tolerates bounded provider clock skew and measured request latency without reviving expired orders", () => {
  const ten = withTimes("01-10-2026 17:15:00", "01-10-2026 17:25:00");
  for (const skew of [-60, -30, 30, 60]) {
    assert.doesNotThrow(() => validateTime(ten, now + skew * 1000));
  }
  assert.doesNotThrow(() => validateTime(ten, now + 64_000, now + 58_000));
  assert.equal(
    validateTime(ten, now - 60_000).until,
    "2026-10-01T11:54:00.000Z",
  );
  const elapsed = withTimes("01-10-2026 17:15:00", "01-10-2026 17:15:01");
  assert.match(
    orderTiming(elapsed, now, now - 2_000).rejection,
    /lifetime elapsed/,
  );
  assert.match(orderTiming(ten, now - 61_000).rejection, /ahead.*60 seconds/);
  assert.match(
    orderTiming(ten, now + 61_000).rejection,
    /precedes.*60 seconds/,
  );
  assert.match(
    orderTiming(ten, now + 600_000).rejection,
    /at or before the server/,
  );
  assert.throws(
    () => validateTime(ten, now + 600_001),
    CheckoutValidationError,
  );
  const legacy = withTimes(undefined, "01-10-2026 17:25:00");
  assert.equal(validateTime(legacy).until, "2026-10-01T11:55:00.000Z");
  assert.match(orderTiming(legacy, now - 1_000).rejection, /Remaining time/);
});

test("reports sanitized reasons for impossible, malformed, reversed, and oversized timestamps", () => {
  for (const bad of [
    "2026-10-01T11:55:00Z",
    "31-02-2026 17:15:00",
    "01-10-2026 24:00:00",
    "private text",
    0,
    null,
  ]) {
    const payload = withTimes(bad, "01-10-2026 17:25:00");
    assert.equal(orderTiming(payload, now).providerCreatedIst, null);
    assert.match(
      orderTiming(payload, now).rejection,
      /creation timestamp is malformed/,
    );
    assert.throws(() => validateTime(payload), CheckoutValidationError);
  }
  assert.match(
    orderTiming(withTimes("01-10-2026 17:15:04", "01-10-2026 17:15:03"), now)
      .rejection,
    /does not follow creation/,
  );
  assert.match(
    orderTiming(withTimes("01-10-2026 17:15:00", "01-10-2026 17:25:01"), now)
      .rejection,
    /exceeds 600 seconds/,
  );
  assert.match(
    orderTiming(withTimes("01-10-2026 17:15:00", undefined), now).rejection,
    /expiration is missing or malformed/,
  );
});

test("documented micro-paisa adjustments bind the base amount to the exact UPI amount", () => {
  for (const offset of ["01", "99"]) {
    const payable = "50." + offset;
    assert.equal(
      parse({
        payable_amount: payable,
        upi_intent: published.data.upi_intent.replace(
          "am=50.00",
          "am=" + payable,
        ),
      }).payable,
      5000 + Number(offset),
    );
  }
  const order_id = published.data.order_id;
  assert.deepEqual(
    readVerification(
      {
        status: "success",
        data: {
          order_id,
          amount: "50.00",
          payable_amount: "50.01",
          utr: "123456789012",
        },
      },
      order_id,
    ),
    { status: "success", amount: 5000, payable: 5001, utr: "123456789012" },
  );
});

test("only provider-declared expiry is accepted from a verification timeout", () => {
  const id = published.data.order_id;
  assert.deepEqual(readVerificationResponse({ status: "expired" }, id, 408), {
    status: "expired",
  });
  assert.deepEqual(
    readVerificationResponse({ status: "error", code: "expired" }, id, 408),
    { status: "expired" },
  );
  assert.throws(() => readVerificationResponse({ status: "pending" }, id, 408));
  assert.throws(() =>
    readVerificationResponse(
      { status: "expired", order_id: "fg_WRONGNUM" },
      id,
      408,
    ),
  );
  assert.throws(() =>
    readVerificationResponse(
      { status: "error", code: "upstream_timeout" },
      id,
      408,
    ),
  );
});
