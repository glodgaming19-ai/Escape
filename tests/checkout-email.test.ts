import { test } from "node:test";
import assert from "node:assert/strict";
import {
  requestCheckoutCode,
  verifyCheckoutEmail,
} from "../rental/checkout-email";
test("checkout verification is bound to recipient and nonce, single-use and server-only", async (t) => {
  Object.assign(process.env, {
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    SUPABASE_URL: "https://ljmjxhjummdkqsyvjeaj.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    RESEND_API_KEY: "fixture",
    TICKET_EMAIL_FROM: "test@example.test",
  });
  const email = "buyer@example.test";
  let code = "",
    emailKey = "",
    digest = "",
    used = false;
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      const path = new URL(input).pathname;
      if (path.endsWith("/consume_limit")) return Response.json(true);
      if (path.endsWith("/arena_customer_challenge")) {
        emailKey = body.p_email_key;
        digest = body.p_digest;
        return Response.json(true);
      }
      if (path.endsWith("/arena_customer_verify")) {
        if (used || body.p_digest !== digest || body.p_email_key !== emailKey)
          return Response.json(null);
        used = true;
        return Response.json("2026-12-30T11:00:00Z");
      }
      assert.equal(path, "/emails");
      assert.deepEqual(body.to, [email]);
      code = body.text.match(/\b\d{6}\b/)[0];
      return Response.json({ id: "test" });
    },
  );
  const result = await requestCheckoutCode(email);
  assert.equal(result.status, 200);
  assert.ok(!("code" in result));
  const proof = { nonce: result.nonce, code };
  assert.equal(await verifyCheckoutEmail("other@example.test", proof), false);
  assert.equal(
    await verifyCheckoutEmail(email, { nonce: "a".repeat(64), code }),
    false,
  );
  assert.equal(await verifyCheckoutEmail(email, proof), true);
  assert.equal(await verifyCheckoutEmail(email, proof), false);
});
