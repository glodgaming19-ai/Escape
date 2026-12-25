import { test } from "node:test";
import assert from "node:assert/strict";
import { defaults, validate, shop } from "../rental/config";
import { ist, day } from "../rental/catalog";
import {
  State,
  createOrder,
  calendar,
  privateOrder,
  tracking,
  adminChange,
  enquiry,
  expire,
  area,
  allocate,
} from "../rental/engine";
import { balance } from "../rental/ledger";
import { finance } from "../rental/finance";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { readFile } from "node:fs/promises";
const now = ist("2026-12-28", "08:00"),
  start = now + 7200000;
function setup(): State {
  const config = structuredClone(defaults);
  Object.assign(config.settings, {
    paused: false,
    deliveryEnabled: true,
    policiesApproved: true,
  });
  config.areas = [
    { pin: "411001", locality: "Test area", distanceKm: 5, enabled: true },
  ];
  config.inventory = ["PS5", "CONTROLLER", "GAME", "CONTROLLER"].map(
    (kind, i) => ({
      kind,
      id: "unit" + i,
      supplier: "S",
      authorised: true,
      condition: "",
      state: "Ready" as const,
      blockStart: "",
      blockEnd: "",
    }),
  );
  config.suppliers = [
    {
      id: "S",
      name: "Test",
      contact: "Test",
      agreement: "",
      liability: "",
      from: "2026-12-28",
      until: "2027-01-04",
      deadline: "2027-01-04T12:00:00+05:30",
      cost: 420000,
      permission: true,
      paid: true,
      notes: "",
    },
  ];
  return {
    config,
    orders: [],
    revision: 0,
    audit: [],
    expenses: [],
    requests: [],
  };
}
const request = {
  start,
  product: "PS5",
  days: 1,
  expected: 99900,
  adult: true,
  accepted: true,
  version: "1",
  customer: {
    name: "Test user",
    email: "test@example.test",
    phone: "9000000000",
    address: "Test address",
    pin: "411001",
    locality: "Test area",
  },
};
test("all durations use integer paise and IST calendar dates, no embedded delivery charge", () => {
  for (const [i, amount] of [
    999, 1899, 2799, 3699, 4599, 5399, 6199,
  ].entries()) {
    const s = setup();
    createOrder(
      s,
      { ...request, days: i + 1, expected: amount * 100, base: 1 },
      now,
    );
    const o = s.orders[0];
    assert.equal(o.base, amount * 100);
    assert.equal(o.end - start, (i + 1) * day);
    assert.equal(o.status, "Pending Approval");
    assert.equal(balance(o).revenue, 0);
  }
});
test("launch permissions, address pairing, policy version and server totals fail closed", () => {
  const s = setup();
  assert.throws(() => createOrder(s, request, now - day));
  assert.throws(() => createOrder(s, { ...request, expected: 100 }, now));
  assert.throws(() => createOrder(s, { ...request, version: "0" }, now));
  assert.throws(() => createOrder(s, { ...request, adult: false }, now));
  assert.ok(area(s.config, "411001"));
  assert.ok(!area(s.config, "Test area", "411002"));
  s.config.settings.radiusKm = 4;
  assert.ok(!area(s.config, "411001"));
  assert.throws(() => createOrder(s, request, now));
  assert.equal(shop(defaults, now).slides.length, 5);
  assert.ok(!JSON.stringify(shop(s.config, now)).includes("deadline"));
});
test("permission, buffer, maintenance and supplier cutoff override campaign dates", () => {
  const s = setup(),
    sp = s.config.suppliers[0];
  const available = () =>
    calendar(s, { product: "PS5", days: 7 }, now).dates.flatMap((d) => d.times);
  assert.deepEqual(available(), [start]);
  sp.permission = false;
  assert.deepEqual(available(), []);
  sp.permission = true;
  s.config.settings.bufferMinutes = 121;
  assert.deepEqual(available(), []);
  s.config.settings.bufferMinutes = 0;
  s.config.inventory[0].state = "Maintenance";
  assert.deepEqual(available(), []);
});
test("inventory hold, duplicate protection, coupon limits and expiry", () => {
  const s = setup();
  s.config.coupons = [
    {
      code: "TEST",
      product: "",
      minimum: 1,
      limit: 1,
      amount: 0,
      percent: 10,
      cap: 5000,
      enabled: true,
      from: "2026-12-28",
      until: "2026-12-31",
    },
  ];
  const booking = { ...request, coupon: "test", expected: 94900 };
  createOrder(s, booking, now);
  assert.throws(() => createOrder(s, request, now));
  assert.throws(() => calendar(s, booking, now));
  assert.equal(allocate(s, ["PS5"], start + day, start + 2 * day, now), null);
  expire(s, now + 31 * 60000);
  assert.equal(s.orders[0].status, "Expired");
  createOrder(s, booking, now + 31 * 60000);
});
test("addon cost guard, quantity, unavailable kits, private projection", () => {
  const s = setup(),
    a = s.config.addons[0];
  a.enabled = true;
  a.approved = true;
  a.cost = 30000;
  assert.throws(() => validate(s.config));
  a.cost = 20000;
  validate(s.config);
  assert.throws(() =>
    createOrder(
      s,
      { ...request, addons: [{ id: "extra", count: 2 }], expected: 149900 },
      now,
    ),
  );
  const access = createOrder(
    s,
    {
      ...request,
      days: 2,
      addons: [{ id: "extra", count: 1 }],
      expected: 239900,
    },
    now,
  );
  const o = privateOrder(s, access);
  assert.equal(o.extras, 50000);
  assert.equal(new Set(o.units).size, 4);
  assert.throws(() => privateOrder(s, { ...access, token: "bad" }));
  const view = tracking(s, o);
  assert.equal(view.pass, "");
  assert.ok(!("customer" in view));
  assert.ok(!("notes" in view));
});
test("extension quote rechecks supplier deadline and conflicting units at approval", () => {
  const s = setup(),
    access = createOrder(s, request, now);
  const act = (op: string, value?: unknown) =>
    adminChange(s, { op, id: access.id, value }, now);
  act("verify");
  act("transition", { status: "Approved" });
  const r = enquiry(
    s,
    { topic: "Extension", ...access, days: 1, details: "Please extend" },
    now,
  );
  assert.equal(r.amount, 90000);
  const schedule = () =>
    adminChange(
      s,
      {
        op: "request",
        id: r.id,
        value: {
          kind: "",
          amount: r.amount,
          response: "OK",
          status: "Scheduled",
        },
      },
      now,
    );
  s.config.suppliers[0].deadline = "2026-12-29T18:00:00+05:30";
  assert.throws(schedule);
  s.config.suppliers[0].deadline = "2027-01-04T12:00:00+05:30";
  schedule();
  assert.equal(s.orders[0].end, start + day * 2);
  assert.throws(schedule);
});
test("manual verification, partial receipts, secure dispatch, returns, inspection, deposit and profit", () => {
  const s = setup();
  s.config.products[0].deposit = 50000;
  s.config.settings.refundTimeline = "After inspection";
  const { id } = createOrder(s, { ...request, expected: 149900 }, now),
    o = s.orders[0];
  const act = (op: string, value?: unknown) =>
    adminChange(s, { op, value, id }, start);
  const status = (status: string) => act("transition", { status });
  const pay = (
    type: string,
    amount: number,
    reference: string,
    verified = true,
  ) =>
    act("payment", {
      type,
      amount,
      reference,
      verified,
      evidence: "",
      method: "Cash",
    });
  assert.throws(() => status("Approved"));
  act("verify");
  status("Approved");
  assert.throws(() => pay("Rental", 99900, "bad", false));
  pay("Rental", 50000, "a");
  assert.throws(() => pay("Rental", 100, "a"));
  pay("Rental", 49900, "b");
  status("Awaiting Payment");
  assert.throws(() => status("Confirmed"));
  pay("Deposit", 50000, "c");
  assert.equal(balance(o).held, 50000);
  assert.equal(finance(s, now).revenue, 99900);
  status("Preparing");
  assert.throws(() => status("Out for Delivery"));
  act("details", {
    notes: "",
    route: "",
    driver: "Staff",
    address: "sample address",
  });
  const inspect = () =>
    act("inspection", { checked: true, photos: [], details: "all ok" });
  inspect();
  status("Out for Delivery");
  assert.throws(() => status("Delivered"));
  act("transition", { status: "Delivered", pass: o.pass, confirmed: true });
  assert.equal(o.pass, "");
  status("Rental Active");
  status("Collection Scheduled");
  status("Returned");
  status("Under Inspection");
  assert.throws(() => status("Inspected"));
  inspect();
  status("Inspected");
  assert.throws(() => pay("Deduction", 200, "x"));
  assert.throws(() => status("Completed"));
  pay("Deposit refund", 50000, "d");
  status("Completed");
  assert.equal(finance(s, now).profit, 99900 - 420000);
  assert.equal(balance(o).held, 0);
});
test("PostgreSQL rejects stale revisions, overlapping allocations and public access", async () => {
  const db = new PGlite({ extensions: { btree_gist } });
  try {
    await db.exec(
      "create extension btree_gist;create role anon;create role authenticated;create role service_role;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[])",
    );
    await db.exec(
      await readFile(
        "supabase/migrations/20261225000000_rental_control.sql",
        "utf8",
      ),
    );
    const s = setup();
    createOrder(s, request, now);
    const commit = async (v: number) =>
      (
        await db.query<{ ok: boolean }>(
          "select rental_commit($1,$2,'customer','order','test') ok",
          [v, JSON.stringify(s)],
        )
      ).rows[0].ok;
    assert.equal(await commit(0), true);
    assert.equal(await commit(0), false);
    s.orders.push({ ...s.orders[0], id: "other" });
    await assert.rejects(commit(1), { code: "23P01" });
    assert.equal(
      (
        await db.query<{ revision: number }>(
          "select revision::int from rental_control",
        )
      ).rows[0].revision,
      1,
    );
    await db.exec("set role anon");
    await assert.rejects(db.query("select rental_read()"));
    await assert.rejects(db.query("select * from rental_records"));
  } finally {
    await db.close();
  }
});
