import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { receiveDiagnostic } from "../lib/owner-gateway-check";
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
};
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
test("retired order still accepts a matching late webhook and verifies exactly once", async (t) => {
  const original = { ...process.env };
  t.after(() => {
    process.env = original;
  });
  Object.assign(process.env, env);
  t.mock.method(Date, "now", () => now);
  const id = "fg_123ABC";
  const row: Record<string, unknown> = { provider_id: id, deadline: now };
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      assert.equal(new URL(input).pathname, "/rest/v1/owner_gateway_check");
      assert.notEqual(init.method, "POST");
      const body = JSON.parse(String(init.body || "{}"));
      if (init.method === "PATCH") {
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
