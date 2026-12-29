import { test } from "node:test";
import assert from "node:assert/strict";
import { barcodePng, ticketScanCode } from "../lib/ticket-barcode.ts";

test("Code 128 tickets retain the full private token and produce a printable PNG", async () => {
  const ticket = "1234567890abcdef".repeat(4);
  const scanned = "EG:" + Buffer.from(ticket, "hex").toString("base64url");
  assert.equal(ticketScanCode(scanned), ticket);
  assert.equal(ticketScanCode(scanned.slice(0, -1) + "B"), "");
  assert.equal(
    ticketScanCode("ESC-20261202-FEDCBA90"),
    "ESC-20261202-FEDCBA90",
  );
  assert.deepEqual(
    (await barcodePng(ticket)).subarray(0, 8),
    Buffer.from("89504e470d0a1a0a", "hex"),
  );
  assert.throws(
    () => barcodePng("ESC-20261202-FEDCBA90"),
    /Invalid gaming ticket/,
  );
});
