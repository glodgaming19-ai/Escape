import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import {
  armed,
  activationReport,
  startDiagnostic,
  receiveDiagnostic,
} from "../lib/owner-gateway-check";
const now = Date.parse("2026-12-28T02:30:00Z");
const env = {
  ...process.env,
  VERCEL_ENV: "production",
  SITE_URL: "https://www.glodcore.in",
  SUPABASE_URL: "https://ljmjxhjummdkqsyvjeaj.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "fixture",
  FAMGATEWAY_API_KEY: "fixture",
  ESCAPE_UPI_ID: "merchant@fam",
  FAMGATEWAY_LIVE_ENABLED: "true",
  RENTAL_FAMGATEWAY_ENABLED: "false",
  RENTAL_BOOKINGS_ENABLED: "false",
  FAMGATEWAY_DIAGNOSTIC_UNTIL: new Date(now + 1800000).toISOString(),
};
test("diagnostic requires production owner, locked rentals and explicit short approval", () => {
  assert.ok(armed("owner", env, now));
  for (const role of [undefined, "admin", "finance", "support", "delivery"])
    assert.ok(!armed(role, env, now));
  for (const override of [
    { VERCEL_ENV: "preview" },
    { RENTAL_BOOKINGS_ENABLED: "staff" },
    { RENTAL_BOOKINGS_ENABLED: "true" },
    { RENTAL_FAMGATEWAY_ENABLED: "true" },
    { FAMGATEWAY_LIVE_ENABLED: "false" },
    { FAMGATEWAY_DIAGNOSTIC_UNTIL: "" },
  ])
    assert.ok(!armed("owner", { ...env, ...override }, now));
  assert.ok(!armed("owner", env, now + 1800000));
});
test("isolated SQL permits one service claim only and denies client access", async () => {
  const pg = new PGlite();
  try {
    await pg.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await pg.exec(readFileSync("docs/owner-gateway-check.sql", "utf8"));
    for (const role of ["anon", "authenticated"]) {
      await pg.exec("set role " + role);
      await assert.rejects(
        pg.exec("select * from owner_gateway_check"),
        /permission denied/,
      );
      await pg.exec("reset role");
    }
    await pg.exec("set role service_role");
    const claim =
      "insert into owner_gateway_check(requested_by) values(gen_random_uuid())";
    await pg.exec(claim);
    await assert.rejects(pg.exec(claim), /duplicate key/);
    await assert.rejects(
      pg.exec("delete from owner_gateway_check"),
      /permission denied/,
    );
    await pg.exec(
      "update owner_gateway_check set provider_id='fg_123ABC',deadline=123 returning *",
    );
  } finally {
    await pg.close();
  }
});
test("one ₹1 POST, no rental writes, independent verification and replay protection", async (t) => {
  const original = { ...process.env };
  t.after(() => {
    process.env = original;
  });
  Object.assign(process.env, env);
  t.mock.method(Date, "now", () => now);
  const id = "fg_123ABC";
  let claimed = false,
    posts = 0;
  const row: Record<string, unknown> = {};
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      const url = new URL(input);
      const body = JSON.parse(String(init.body || "{}"));
      if (url.hostname === "famgateway.in") {
        assert.ok(claimed);
        posts++;
        assert.equal(body.amount, 1);
        assert.equal(
          body.webhook_url,
          env.SITE_URL + "/api/famgateway/webhook",
        );
        return Response.json({
          status: "success",
          data: {
            order_id: id,
            upi_id: "merchant@fam",
            amount: 1,
            payable_amount: 1,
            checkout_url: "https://famgateway.in/pay.php?order_id=" + id,
            upi_intent: "upi://pay?pa=merchant@fam&tn=" + id + "&am=1&cu=INR",
            created_at_ist: "28-12-2026 08:00:00",
            expires_at_ist: "28-12-2026 08:10:00",
          },
        });
      }
      assert.equal(url.pathname, "/rest/v1/owner_gateway_check");
      if (init.method === "POST") {
        if (claimed) return Response.json({ code: "23505" }, { status: 409 });
        claimed = true;
      } else if (init.method === "PATCH") {
        if (body.utr && row.utr)
          return Response.json(
            { code: "PGRST116", details: "The result contains 0 rows" },
            { status: 406 },
          );
        Object.assign(row, body);
      }
      return Response.json(init.method === "GET" ? [row] : row);
    },
  );
  const user = { role: "owner", id: "owner" };
  await assert.rejects(startDiagnostic({ ...user, role: "admin" }));
  await startDiagnostic(user);
  await assert.rejects(startDiagnostic(user));
  assert.equal(posts, 1);
  assert.ok(row.deadline);
  const event = {
    kind: "live" as const,
    amount: 100,
    id,
    transaction: "txn01",
    utr: "123456789012",
  };
  const fake = async (amount: number) =>
    Response.json({
      status: "success",
      order_id: id,
      amount,
      utr: event.utr,
      transaction_id: event.transaction,
    });
  assert.equal(
    await receiveDiagnostic({ ...event, amount: 101 }, () => fake(1)),
    false,
  );
  await assert.rejects(receiveDiagnostic(event, () => fake(2)));
  assert.ok(!row.verified_at);
  assert.ok(await receiveDiagnostic(event, () => fake(1)));
  assert.ok(row.verified_at);
  assert.ok(
    await receiveDiagnostic(event, async () => {
      throw Error("duplicate");
    }),
  );
});

test("deployment SQL passes only before use and rollback preserves every claim", async () => {
  const pg = new PGlite();
  const sql = (name: string) =>
    readFileSync("docs/owner-gateway-" + name + ".sql", "utf8");
  try {
    await pg.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await pg.exec(sql("check"));
    const result = async () =>
      (await pg.query<{ result: string }>(sql("verify"))).rows[0].result;
    assert.equal(await result(), "PASS");
    await pg.exec("grant select on owner_gateway_check to anon");
    assert.equal(await result(), "STOP");
    await pg.exec(sql("rollback"));
    await pg.exec(sql("check"));
    await pg.exec(
      "insert into owner_gateway_check(requested_by) values(gen_random_uuid())",
    );
    assert.equal(await result(), "STOP");
    await assert.rejects(pg.exec(sql("rollback")), /already claimed/);
    assert.equal(
      (await pg.query("select singleton from owner_gateway_check")).rows.length,
      1,
    );
  } finally {
    await pg.close();
  }
});

test("Owner checks distinguish deployed configuration failures without revealing merchant data", () => {
  const time = Date.parse("2026-12-27T14:11:00Z");
  const current = {
    ...env,
    FAMGATEWAY_DIAGNOSTIC_UNTIL: "2026-12-27T14:35:26Z",
  };
  const cases = [
    ["FAMGATEWAY_DIAGNOSTIC_UNTIL", "2026-12-27T14:02:14Z", "Expired"],
    ["FAMGATEWAY_DIAGNOSTIC_UNTIL", "invalid", "Invalid"],
    ["FAMGATEWAY_DIAGNOSTIC_UNTIL", "2026-12-27T15:11:01Z", "one hour"],
    ["SITE_URL", "https://escape.glodcore.in", "Wrong origin"],
    ["SITE_URL", "https://private:secret@example.test", "bare HTTPS"],
    ["FAMGATEWAY_API_KEY", "  ", "Missing"],
    ["ESCAPE_UPI_ID", "private-value", "Invalid"],
    ["RENTAL_BOOKINGS_ENABLED", "false\n", "whitespace"],
    ["RENTAL_FAMGATEWAY_ENABLED", "", "Missing"],
    ["RENTAL_BOOKINGS_ENABLED", "staff", "exactly false"],
    ["FAMGATEWAY_LIVE_ENABLED", "false", "not true"],
  ];
  const clean = activationReport("owner", current, time);
  assert.equal(clean.allowed, true);
  assert.equal(clean.expiresUTC, "2026-12-27T14:35:26.000Z");
  for (const [key, value, reason] of cases) {
    const config = { ...current, [key]: value };
    const report = activationReport("owner", config, time);
    assert.equal(armed("owner", config, time), false);
    const failures = Object.entries(report.checks).filter(([, r]) => r);
    assert.equal(failures.length, 1);
    assert.equal(failures[0][0], key);
    assert.ok(failures[0][1]?.includes(reason));
    assert.doesNotMatch(
      JSON.stringify(report),
      /private|secret|fixture|merchant@fam|escape\.glodcore/,
    );
  }
});
