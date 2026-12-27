import { test } from "node:test";
import assert from "node:assert/strict";
import { deliver, testDelivery, ticketNotice } from "../rental/mail";
import type { Order, Ticket } from "../rental/engine";
import { recoveryFailure } from "../lib/recovery-mail";

test("recovery error classification hides account state and provider details", () => {
  for (const code of ["user_not_found", "user_banned", "email_not_confirmed"])
    assert.equal(recoveryFailure({ code, status: 400 }), null);
  assert.equal(recoveryFailure({ status: 429 })?.status, 429);
  assert.equal(
    recoveryFailure({ code: "over_email_send_rate_limit", status: 400 })
      ?.status,
    429,
  );
  assert.equal(
    recoveryFailure({ code: "email_address_not_authorized", status: 400 })
      ?.status,
    503,
  );
  assert.equal(recoveryFailure({ status: 500 })?.reason, "auth_send_failed");
  assert.equal(
    JSON.stringify(recoveryFailure({ code: "private", status: 403 })).includes(
      "private",
    ),
    false,
  );
});
test("transactional notifications require production, verified contacts and provider acceptance", async (t) => {
  const to = "staff@example.test",
    from = "Escape <sender@example.test>";
  Object.assign(process.env, {
    NODE_ENV: "production",
    VERCEL_ENV: "preview",
    RESEND_API_KEY: "test",
    TICKET_EMAIL_FROM: from,
  });
  const o = {
    id: "test",
    title: "<img>",
    customer: { email: to },
    history: [],
    payments: [],
    start: 1,
    end: 2,
    invoice: "INV",
    base: 100,
    deposit: 200,
    discount: 0,
    extras: 0,
    games: 0,
    status: "Pending Approval",
  } as unknown as Order;
  const ticket = {
    order: o.id,
    email: to,
    id: "request",
    topic: "Feedback",
    response: "private",
  } as Ticket;
  let status = 200;
  const subjects: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(init.redirect, "error");
    const body = JSON.parse(String(init.body));
    assert.equal(body.from, from);
    assert.deepEqual(body.to, [to]);
    assert.doesNotMatch(body.html, /<img>|private response/);
    assert.ok(new Headers(init.headers).get("Idempotency-Key"));
    if (body.attachments) assert.equal(body.attachments[0].content, "cGRm");
    subjects.push(body.subject);
    return Response.json(
      status === 200 ? { id: "test-id" } : { message: "private" },
      { status },
    );
  });
  assert.equal((await testDelivery(to)).ok, false);
  process.env.VERCEL_ENV = "production";
  assert.equal((await deliver(o)).ok, false);
  await ticketNotice(ticket, o, false, 1);
  o.emailVerified = true;
  await ticketNotice({ ...ticket, email: "other@example.test" }, o, false, 1);
  assert.equal(subjects.length, 0);
  assert.equal((await testDelivery(to)).ok, true);
  for (const title of [
    "Booking summary",
    "Payment update",
    "Payment received",
    "Rental update",
  ])
    assert.equal((await deliver(o, undefined, title)).ok, true);
  for (const title of ["Invoice", "Receipt"])
    assert.equal((await deliver(o, Buffer.from("pdf"), title)).ok, true);
  for (const topic of ["Feedback", "Support"])
    for (const reply of [true, false])
      assert.equal(
        (await ticketNotice({ ...ticket, topic }, o, reply, 1))?.ok,
        true,
      );
  assert.equal(new Set(subjects).size, 11);
  for (status of [403, 429, 500]) {
    const result = await testDelivery(to);
    assert.equal(result.ok, false);
    assert.equal(result.status, status === 429 ? 429 : 503);
    assert.doesNotMatch(result.error, /private/);
  }
});
