import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  expiryInIst,
  famGatewayRequest,
  gatewayEvent,
  orderResponse,
  readVerification,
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
  assert.equal(
    orderResponse.safeParse({
      status: "success",
      data: {
        order_id: event.order_id,
        amount: "499",
        payable_amount: "499",
        upi_id: "test@fam",
        upi_intent: "upi://pay",
        expires_at_ist: "08-09-2026 09:20:20",
      },
    }).success,
    true,
  );
  assert.equal(expiryInIst("08-09-2026 09:20:20"), "2026-09-08T03:50:20.000Z");
  assert.equal(rupeesToPaise("49.25"), 4925);
  assert.equal(rupeesToPaise("49.255"), null);
  assert.deepEqual(readVerification(event, event.order_id), {
    status: "success",
    amount: 49900,
    utr: event.utr,
  });
  assert.deepEqual(
    readVerification(
      { status: "success", data: { ...event, payable_amount: "499.00" } },
      event.order_id,
    ),
    { status: "success", amount: 49900, utr: event.utr },
  );
  assert.deepEqual(readVerification({ status: "pending" }, event.order_id), {
    status: "pending",
  });
  assert.throws(() => readVerification(event, "fg_ANOTHER1"));
  assert.throws(() =>
    readVerification(
      { status: "success", data: { ...event, payable_amount: 498 } },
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
