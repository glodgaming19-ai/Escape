import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { POST } from "../app/api/famgateway/webhook/route";
test("signed synthetic FamGateway HTTP test works without a database or live opt-in", async () => {
  const key = randomUUID();
  process.env.FAMGATEWAY_API_KEY = key;
  delete process.env.SUPABASE_URL;
  delete process.env.FAMGATEWAY_LIVE_ENABLED;
  const event = {
    event: "payment.success",
    order_id: "TEST-6B0F059F16C31",
    transaction_id: "TEST_TXN_6B0F059F16C42",
    amount: "100.00",
    payable_amount: "100.00",
    status: "success",
    utr: "123456789012",
    sender_name: "FamGateway Tester",
    is_test: true,
  };
  const run = (data: object, valid = true) => {
    const body = JSON.stringify(data);
    return POST(
      new NextRequest("https://example.test/api/famgateway/webhook", {
        method: "POST",
        headers: {
          "X-FamGateway-Event": "payment.success",
          "X-FamGateway-Signature": createHmac("sha256", key)
            .update(valid ? body : body + " ")
            .digest("hex"),
        },
        body,
      }),
    );
  };
  assert.equal((await run(event)).status, 200);
  assert.equal((await run(event, false)).status, 401);
  assert.equal((await run({ ...event, utr: "123" })).status, 400);
  assert.equal((await run({ ...event, is_test: false })).status, 400);
});
