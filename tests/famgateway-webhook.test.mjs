import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readSignedGatewayEvent } from "../lib/famgateway-protocol.ts";

const key = "webhook-test-key";
const synthetic = {
  event: "payment.success",
  order_id: "TEST-6B0F059F16C31",
  amount: "100.00",
  payable_amount: "100.00",
  status: "success",
  transaction_id: "TEST_TXN_6B0F059F16C42",
  utr: "420987654321",
  sender_name: "FamGateway Tester",
  is_test: true,
};
const body = (value) => Buffer.from(JSON.stringify(value));
const sign = (value) => createHmac("sha256", key).update(value).digest("hex");
const read = (value) => readSignedGatewayEvent(value, sign(value), key);

test("signed dashboard test events accept independent order and transaction IDs", () => {
  assert.deepEqual(read(body(synthetic)), { kind: "test" });
});

test("missing, invalid and tampered signatures are rejected before parsing", () => {
  const raw = body(synthetic);
  for (const supplied of [null, "bad", sign(Buffer.from("different"))]) {
    assert.equal(
      readSignedGatewayEvent(raw, supplied, key).kind,
      "invalid signature",
    );
  }
  assert.equal(
    readSignedGatewayEvent(Buffer.from("{"), null, key).kind,
    "invalid signature",
  );
});

test("signed malformed test events cannot fall through to real payment verification", () => {
  for (const change of [
    { is_test: undefined },
    { is_test: false },
    { is_test: "true" },
    { order_id: "fg_DYCBZH5D" },
    { order_id: "TEST-6B0F059F16C3Z" },
    { transaction_id: "TEST_TXN_6B0F059F16C4Z" },
    { utr: "1234" },
    { sender_name: "" },
    { payable_amount: 99 },
    { amount: 0, payable_amount: 0 },
    { status: "pending" },
    { event: "payment.failed" },
  ]) {
    assert.equal(read(body({ ...synthetic, ...change })).kind, "invalid event");
  }
  assert.equal(read(Buffer.from("{")).kind, "invalid event");
});

test("real orders retain strict order ID, UTR and test-marker checks", () => {
  const real = {
    event: "payment.success",
    status: "success",
    order_id: "fg_DYCBZH5D",
    utr: "420987654321",
  };
  assert.deepEqual(read(body(real)), { kind: "live", event: real });
  assert.equal(read(body({ ...real, is_test: false })).kind, "live");
  for (const change of [
    { order_id: "bad" },
    { utr: "invalid" },
    { is_test: true },
    { is_test: "false" },
  ]) {
    assert.equal(read(body({ ...real, ...change })).kind, "invalid event");
  }
});
