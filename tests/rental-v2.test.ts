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
  followUp,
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
    earliest: "2026-12-28",
    manualFallback: true,
    gtaVerified: true,
    deliveryEnabled: true,
    policiesApproved: true,
  });
  config.products[0].kit = "PS5,CONTROLLER,GTA6";
  config.areas = [
    { pin: "411001", locality: "Test area", distanceKm: 5, enabled: true },
  ];
  config.inventory = ["PS5", "CONTROLLER", "GTA6", "CONTROLLER"].map(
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
    await db.exec(
      "create schema auth;create table auth.users(id uuid primary key);create table profiles(id uuid primary key,role text)",
    );
    const existing = {
      id: "archived",
      status: "Completed",
      customer: { name: "Archive" },
      payments: [
        {
          reference: "Before-V21",
          amount: 10000,
          verified: true,
          type: "Rental",
        },
      ],
    };
    await db.query(
      "insert into rental_records(kind,id,detail) values('orders','archived',$1)",
      [JSON.stringify(existing)],
    );
    const checkSql = await readFile("docs/domain-preflight.sql", "utf8");
    assert.equal(
      (await db.query<{ v21_staff: boolean }>(checkSql)).rows[0].v21_staff,
      false,
    );
    await db.exec(
      await readFile(
        "docs/pending-sql/20261226000000_rental_operations.sql",
        "utf8",
      ),
    );
    assert.ok(
      Object.values(
        (await db.query<Record<string, boolean>>(checkSql)).rows[0],
      ).every(Boolean),
    );
    const access = (
      await db.query<Record<string, boolean>>(
        await readFile("docs/verify-rental-access.sql", "utf8"),
      )
    ).rows[0];
    assert.ok(Object.values(access).every(Boolean), JSON.stringify(access));
    assert.deepEqual(
      (
        await db.query<{ detail: unknown }>(
          "select detail from rental_records where id='archived'",
        )
      ).rows[0].detail,
      existing,
    );
    assert.equal(
      (
        await db.query<{ order_id: string }>(
          "select order_id from rental_payment_refs where reference='before-v21'",
        )
      ).rows[0].order_id,
      "archived",
    );
    const owner = "00000000-0000-4000-8000-000000000001",
      member = "00000000-0000-4000-8000-000000000002";
    await db.query("insert into auth.users values($1),($2)", [owner, member]);
    await db.query("insert into rental_staff values($1,'owner')", [owner]);
    await db.query("select rental_assign($1,$2,'support')", [owner, member]);
    await assert.rejects(
      db.query("select rental_assign($1,$2,'admin')", [member, owner]),
    );
    await db.query("select rental_assign($1,$2,'revoked')", [owner, member]);
    assert.equal(
      (
        await db.query<{ role: string }>("select rental_role($1) role", [
          member,
        ])
      ).rows[0].role,
      "revoked",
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
    const lookup = await db.query<{ data: { count: number } }>(
      "select rental_orders_page('test','','2026-12-28',0) data",
    );
    assert.equal(lookup.rows[0].data.count, 1);
    s.orders[0].payments.push({
      reference: "Receipt42",
      method: "Cash",
      verified: true,
      at: now,
      amount: 99900,
      type: "Rental",
      evidence: "",
    });
    await db.query(
      "update rental_records set detail=$1 where kind='orders' and id<>'archived'",
      [JSON.stringify(s.orders[0])],
    );
    await assert.rejects(
      db.query("insert into rental_records values('orders','collision',$1)", [
        JSON.stringify(s.orders[0]),
      ]),
      { code: "23505" },
    );
    s.orders[0].payments = [];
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
    for (const mode of ["overview", "calendar"]) {
      const result = await db.query("select rental_view($1)", [mode]);
      assert.ok(!JSON.stringify(result.rows).includes(request.customer.email));
    }
    await db.exec(
      await readFile(
        "docs/pending-sql/20261227000000_rental_gateway.sql",
        "utf8",
      ),
    );
    const result = await db.query<Record<string, boolean>>(
      await readFile("docs/verify-rental-gateway.sql", "utf8"),
    );
    assert.ok(Object.values(result.rows[0]).every(Boolean));
    await db.exec("set role service_role");
    assert.equal(
      (
        await db.query<{ ready: boolean }>(
          "select rental_gateway_ready() ready",
        )
      ).rows[0].ready,
      true,
    );
    await db.exec("reset role");
    const attempt = {
      id: "fg_PQRS0123",
      transaction: "TXN100",
      utr: "123456789012",
    };
    const insert = (key: string, g: object) =>
      db.query("insert into rental_records values('orders',$1,$2)", [
        key,
        JSON.stringify({ gateway: g, payments: [] }),
      ]);
    await insert("gateway-test", attempt);
    for (const [key, value] of Object.entries(attempt))
      await assert.rejects(insert("duplicate-" + key, { [key]: value }), {
        code: "23505",
      });
    await db.exec("set role anon");
    await assert.rejects(db.query("select rental_gateway_ready()"));
    await assert.rejects(db.query("select rental_view('overview')"));
    await assert.rejects(db.query("select * from rental_staff"));
    await assert.rejects(db.query("select rental_read()"));
    await assert.rejects(db.query("select * from rental_records"));
  } finally {
    await db.close();
  }
});
test("resubmission replays the private receipt and creates each enquiry once", () => {
  const s = setup(),
    input = {
      ...request,
      requestKey: crypto.randomUUID(),
      monitor: true,
      gamesRequested: "Football",
    };
  const first = createOrder(s, input, now);
  assert.deepEqual(createOrder(s, input, now + 500), first);
  assert.equal(s.orders.length, 1);
  assert.equal(s.requests.length, 2);
  assert.ok(s.requests.every((t) => t.order === first.id));
  assert.throws(() => createOrder(s, { ...input, monitor: false }, now));
  assert.ok(!JSON.stringify(tracking(s, s.orders[0])).includes("requestHash"));
});
test("stock, unrelated blocks, date cutoff and waitlist gates use the requested interval", () => {
  const s = setup(),
    input = { product: "PS5", days: 3 };
  Object.assign(s.config.addons[0], {
    enabled: true,
    approved: true,
    cost: 20000,
  });
  let result = calendar(s, input, now);
  assert.equal(result.extras[start].extra, 1);
  assert.equal(result.dates.at(-1)?.outside, true);
  assert.equal(result.waitlist, false);
  createOrder(s, request, now);
  s.config.inventory = s.config.inventory.filter((x) => x.kind !== "GTA6");
  result = calendar(s, input, now);
  assert.ok(result.diagnostics.includes("GTA6 • missing units"));
  assert.ok(!result.dates.some((d) => d.reserved));
  assert.ok(result.waitlist);
  s.config.settings.paused = true;
  assert.equal(calendar(s, input, now).waitlist, false);
});

test("order acceptance is independent of available inventory and follows the server clock", () => {
  const s = setup();
  assert.equal(calendar(s, request, now).closed, "");
  assert.match(calendar(s, request, now - day).closed, /open/);
  s.config.settings.paused = true;
  const result = calendar(s, request, now);
  assert.match(result.closed, /paused/);
  assert.ok(result.dates.some((d) => d.times.length));
  assert.equal(result.waitlist, false);
  assert.throws(() => createOrder(s, request, now), /paused/);
});

test("pending refunds reserve funds and verified settlements target the right request", () => {
  const s = setup(),
    { id } = createOrder(s, request, now),
    order = s.orders[0];
  const act = (op: string, value?: unknown) =>
    adminChange(s, { op, id, value }, now);
  const record = (
    type: string,
    amount: number,
    reference: string,
    settles?: string,
  ) =>
    act("payment", {
      type,
      amount,
      reference,
      settles,
      verified: true,
      evidence: "",
      method: "UPI",
    });
  act("verify", "phone");
  act("transition", { status: "Approved" });
  record("Rental", 99900, "original");
  assert.equal(order.status, "Confirmed");
  record("Pending refund", 40000, "request1");
  record("Pending refund", 40000, "request2");
  assert.throws(() => record("Pending refund", 20000, "over"));
  assert.throws(() => act("transition", { status: "Preparing" }));
  assert.throws(() => record("Refund", 40000, "no-link"));
  assert.throws(() => record("Refund", 40000, "invalid", "other"));
  record("Refund", 10000, "part", "request2");
  assert.equal(balance(order).pending, 70000);
  assert.equal(balance(order).revenue, 89900);
  assert.throws(() => record("Refund", 31000, "too-much", "request2"));
  record("Refund", 30000, "final", "request2");
  assert.equal(order.payments[1].type, "Pending refund");
  assert.equal(order.payments[2].type, "Refund reconciled");
  assert.equal(balance(order).pending, 40000);
  assert.throws(() => record("Refund", 1, "again", "request2"));
  assert.ok(!JSON.stringify(tracking(s, order)).includes("request2"));
});

test("private feedback validates scores and cannot change equipment or finances", () => {
  const s = setup(),
    input = {
      topic: "Feedback",
      name: "Visitor",
      email: "visitor@example.test",
      rating: 4,
      area: "Website",
      details: "More pictures please",
    };
  for (const rating of [0, 6, 2.5, undefined])
    assert.throws(() => enquiry(s, { ...input, rating }, now));
  assert.throws(() => enquiry(s, { ...input, area: "unknown" }, now));
  assert.throws(() => enquiry(s, { ...input, topic: "Cancellation" }, now));
  const { id } = enquiry(s, input, now);
  assert.equal(s.requests[0].rating, 4);
  assert.ok(!JSON.stringify(shop(s.config, now)).includes(input.details));
  const reply = {
    status: "Completed",
    amount: 0,
    response: "Thanks",
    kind: "",
  };
  const update = (value: unknown) =>
    adminChange(s, { op: "request", value, id }, now);
  assert.throws(() => update({ ...reply, amount: 100 }));
  assert.throws(() => update({ ...reply, status: "Scheduled" }));
  update(reply);
  assert.equal(s.requests[0].response, "Thanks");
  assert.equal(s.orders.length, 0);
});

test("noon across New Year, collection mismatch and unrelated waitlist dates", () => {
  const s = setup(),
    noon = ist("2026-12-29", "12:00");
  Object.assign(s.config.settings, {
    handoverTimes: "12:00,18:00",
    collectionTimes: "12:00",
  });
  const input = { ...request, start: noon, days: 3, expected: 279900 };
  assert.deepEqual(
    calendar(s, input, now).dates.find((x) => x.date === "2026-12-29")?.times,
    [noon],
  );
  createOrder(s, input, now);
  assert.equal(s.orders[0].end, ist("2027-01-01", "12:00"));
  s.config.inventory = [];
  const w = {
    topic: "Waitlist",
    product: "PS5",
    days: 1,
    desired: "2026-12-29",
    details: "Please notify",
    name: "Tester",
    email: "tester@example.test",
  };
  assert.throws(() => enquiry(s, w, noon + 1));
  enquiry(s, { ...w, desired: "2026-12-30" }, noon + 1);
  assert.equal(s.orders.length, 1);
  assert.equal(s.requests[0].amount, 0);
});
test("order-linked feedback needs a private key, resists repeats and cannot be re-linked", () => {
  const s = setup(),
    access = createOrder(s, request, now);
  const data = {
    ...access,
    topic: "Feedback",
    rating: 5,
    area: "Delivery",
    details: "Clear instructions",
  };
  assert.throws(() => enquiry(s, { ...data, token: "invalid" }, now));
  const receipt = enquiry(s, data, now);
  assert.throws(() => enquiry(s, data, now + 10), /already received/);
  assert.throws(() =>
    adminChange(s, { op: "link", id: receipt.id, value: access.id }, now),
  );
  assert.equal(s.requests.length, 1);
  assert.equal(s.orders[0].payments.length, 0);
  assert.equal(tracking(s, s.orders[0]).requests[0].rating, 5);
});
test("manual attempts never release an unpaid rental or count as verified receipts", () => {
  const s = setup(),
    { id } = createOrder(s, request, now),
    o = s.orders[0];
  const act = (op: string, value: unknown) =>
    adminChange(s, { op, id, value }, now);
  act("verify", "phone");
  act("transition", { status: "Approved" });
  for (const type of ["Processing", "Failed", "Cancelled"]) {
    act("payment", {
      type,
      amount: 99900,
      method: "UPI",
      reference: type,
      evidence: "",
      verified: true,
    });
    assert.equal(balance(o).revenue, 0);
    assert.equal(balance(o).paid, false);
    assert.equal(balance(o).status, "Payment " + type.toLowerCase());
    assert.equal(o.payments.at(-1)?.verified, false);
  }
});

import { permittedDatabase } from "../lib/deployment";
test("previews reject inherited production variables and production rejects staging", () => {
  const prod = "https://ljmjxhjummdkqsyvjeaj.supabase.co",
    staging = "https://abcdefghijklmnopqrst.supabase.co";
  assert.ok(permittedDatabase(prod, "production"));
  assert.ok(!permittedDatabase(prod + "/", "preview"));
  assert.ok(!permittedDatabase(prod.toUpperCase(), "preview"));
  assert.ok(permittedDatabase(staging, "preview"));
  assert.ok(!permittedDatabase(staging, "production"));
  assert.ok(!permittedDatabase("http://127.0.0.1", "preview"));
});
test("launch dates, advance orders, verified game, seven days and inspection cutoff", () => {
  const s = setup();
  const a = ist("2026-12-30", "12:00"),
    b = ist("2027-01-06", "12:00");
  const cfg = s.config;
  cfg.settings.earliest = defaults.settings.earliest;
  Object.assign(cfg.suppliers[0], {
    until: "2027-01-06",
    deadline: "2027-01-06T14:00:00+05:30",
  });
  const input = { ...request, start: a, days: 7, expected: 619900 };
  const dates = () => calendar(s, input, now).dates;
  assert.equal(dates()[0].date, "2026-12-30");
  assert.ok(dates()[0].times.includes(a));
  assert.ok(!dates()[0].times.includes(a + 7200000));
  assert.equal(dates()[1].status, "Outside rental period");
  assert.equal(shop(cfg, now).products[0].name, "PS5 + GTA VI Rental Bundle");
  cfg.inventory[2].kind = "GAME";
  assert.doesNotMatch(shop(cfg, now).products[0].name, /GTA/);
  assert.throws(() => createOrder(s, input, now));
  cfg.inventory[2].kind = "GTA6";
  cfg.settings.gtaVerified = false;
  assert.throws(() => createOrder(s, input, now), /permission/);
  cfg.settings.gtaVerified = true;
  cfg.settings.manualFallback = false;
  assert.throws(() => createOrder(s, input, now), /checkout/);
  assert.equal(s.orders.length, 0);
  cfg.settings.manualFallback = true;
  cfg.inventory[2].state = "Maintenance";
  assert.equal(dates()[0].status, "Maintenance");
  cfg.inventory[2].state = "Ready";
  createOrder(s, input, now);
  assert.equal(s.orders[0].end, b);
  assert.equal(s.orders[0].title, "PS5 + GTA VI Rental Bundle");
  assert.equal(
    s.orders[0].agreement.conditions,
    shop(cfg, now).products[0].conditions,
  );
  assert.equal(dates()[0].status, "Temporarily reserved");
  expire(s, now + 31 * 60000);
  assert.equal(dates()[0].status, "Available");
  cfg.products[0].plans[0].price = 100001;
  assert.throws(() => validate(cfg), /approved/);
  assert.throws(
    () => createOrder(s, { ...request, start: a, expected: 100001 }, now),
    /pricing/,
  );
});
test("private feedback threads require matching credentials and cannot book or charge", () => {
  const s = setup(),
    v = enquiry(
      s,
      {
        topic: "Feedback",
        area: "Payment",
        rating: 3,
        name: "Customer",
        email: "guest@example.test",
        details: "I have a question",
      },
      now,
    );
  const data = { ...v, ticket: v.id, message: "More details" };
  assert.throws(() => followUp(s, { ...data, token: "wrong" }, now));
  const reply = (status: string) =>
    adminChange(
      s,
      {
        op: "request",
        id: v.id,
        value: { status, response: "How can we help?", amount: 0, kind: "" },
      },
      now,
    );
  reply("Awaiting customer response");
  followUp(s, data, now + 1);
  assert.equal(s.requests[0].thread?.length, 2);
  assert.throws(() => followUp(s, data, now + 2));
  reply("Completed");
  assert.throws(() => followUp(s, { ...data, message: "another" }, now + 3));
  assert.equal(s.orders.length, 0);
});

import {
  applyProof,
  reserve,
  openSession,
  verify,
  proof,
  signedNotice,
  enabled,
} from "../rental/gateway";
import { famGatewayConfig } from "../lib/famgateway-config";
import { createHmac, randomUUID } from "node:crypto";
const mockConfig = famGatewayConfig({
  NODE_ENV: "test",
  FAMGATEWAY_API_KEY: randomUUID(),
  ESCAPE_UPI_ID: "merchant@fam",
  SITE_URL: "https://example.test",
});
const providerID = "fg_DYCBZH5D";
function automatic() {
  const s = setup();
  s.config.settings.manualFallback = false;
  s.config.products[0].deposit = 50000;
  createOrder(
    s,
    { ...request, requestKey: randomUUID(), expected: 149900 },
    now,
    true,
  );
  const o = s.orders[0];
  reserve(o, now);
  return { s, o, g: o.gateway! };
}
function created(payable = "1499.00") {
  return {
    status: "success",
    data: {
      order_id: providerID,
      upi_id: "merchant@fam",
      amount: "1499",
      payable_amount: payable,
      checkout_url: "https://famgateway.in/pay.php?order_id=" + providerID,
      qr_url: "https://famgateway.in/api/qr-image.php?order_id=" + providerID,
      upi_intent:
        "upi://pay?pa=merchant@fam&pn=FamPay&tr=" +
        providerID +
        "&tn=" +
        providerID +
        "&am=" +
        payable +
        "&cu=INR",
      created_at_ist: "28-12-2026 08:00:00",
      expires_at_ist: "28-12-2026 08:10:00",
    },
  };
}
const noticePayload = {
  event: "payment.success",
  order_id: providerID,
  amount: "1499.00",
  payable_amount: "1499.00",
  status: "success",
  transaction_id: "TXN_1234567890",
  utr: "428712345678",
};
function signed(data: object) {
  const raw = Buffer.from(JSON.stringify(data));
  return signedNotice(
    raw,
    createHmac("sha256", mockConfig.apiKey).update(raw).digest("hex"),
    mockConfig.apiKey,
  );
}
test("automatic UPI checkout binds amount, hold, confirmation, deposit, invoice and webhook replay", async () => {
  const { s, o, g } = automatic();
  assert.equal(enabled({ NODE_ENV: "test" }), false);
  assert.throws(() =>
    adminChange(
      s,
      { id: o.id, op: "transition", value: { status: "Approved" } },
      now,
    ),
  );
  let sent: any;
  const attempt = await openSession(
    g,
    mockConfig,
    async (url, options) => {
      sent = { url: String(url), body: JSON.parse(String(options?.body)) };
      return Response.json(created());
    },
    () => now,
  );
  assert.deepEqual(sent, {
    url: "https://famgateway.in/api/create-order",
    body: {
      amount: 1499,
      webhook_url: "https://example.test/api/famgateway/webhook",
      redirect_url: "https://example.test/payment",
    },
  });
  assert.equal(attempt.state, "pending");
  assert.equal(attempt.deadline, now + 600000);
  o.gateway = attempt;
  const event = signed(noticePayload);
  assert.ok(event.kind === "live");
  let verified = false;
  const v = await verify(attempt, mockConfig.apiKey, event, async (url,init) => {
    const u = new URL(String(url));
    verified =
      u.hostname === "famgateway.in" &&
      u.pathname === "/api/verify-order.php" &&
      !u.searchParams.has("api_key") && new Headers(init?.headers).get("X-Api-Key") === mockConfig.apiKey &&
      u.searchParams.get("order_id") === providerID;
    return Response.json(noticePayload);
  });
  assert.ok(verified);
  assert.ok(applyProof(s, o, v, now + 1000));
  assert.equal(o.status, "Confirmed");
  assert.equal(o.verified, false);
  assert.equal(balance(o).revenue, 99900);
  assert.equal(balance(o).held, 50000);
  assert.ok(o.invoice);
  assert.equal(applyProof(s, o, v, now + 2000), false);
  assert.equal(o.payments.length, 2);
  assert.ok(!JSON.stringify(tracking(s, o)).includes(noticePayload.utr));
});
test("ambiguous creation has no retry and changed payable, host or UPI are quarantined", async () => {
  const { g } = automatic();
  let calls = 0;
  const unknown = await openSession(
    g,
    mockConfig,
    async () => {
      calls++;
      throw Error("timeout");
    },
    () => now,
  );
  assert.equal(calls, 1);
  assert.equal(unknown.state, "unknown");
  for (const input of [
    created("1499.01"),
    {
      status: "success",
      data: { ...created().data, checkout_url: "https://example.test/" },
    },
    { status: "success", data: { ...created().data, upi_id: "wrong@fam" } },
  ]) {
    const result = await openSession(
      g,
      mockConfig,
      async () => Response.json(input),
      () => now,
    );
    assert.equal(result.id, providerID);
    assert.equal(result.state, "review");
    assert.equal(result.intent, undefined);
  }
});
test("webhooks cannot substitute verification, change amounts or auto-confirm a released hold", async () => {
  const { s, o, g } = automatic();
  const active = await openSession(
    g,
    mockConfig,
    async () => Response.json(created()),
    () => now,
  );
  o.gateway = active;
  assert.equal(
    signed({ ...noticePayload, payable_amount: "1499.01" }).kind,
    "invalid event",
  );
  assert.equal(
    signedNotice(Buffer.from("{}"), "0".repeat(64), mockConfig.apiKey).kind,
    "invalid signature",
  );
  const event = signed(noticePayload);
  assert.ok(event.kind === "live");
  for (const delta of [
    { amount: 1498 },
    { currency: "USD" },
    { upi_id: "another@fam" },
    { is_test: true },
    { utr: "111111111111" },
    { transaction_id: "TX2" },
    { order_id: "fg_WRONGID" },
  ])
    assert.throws(() =>
      proof({ ...noticePayload, ...delta }, 200, active, event),
    );
  assert.equal(
    applyProof(
      s,
      o,
      proof({ status: "pending", order_id: providerID }, 200, active),
      now,
    ),
    false,
  );
  assert.equal(
    applyProof(
      s,
      o,
      proof({ status: "expired", order_id: providerID }, 200, active),
      now + 600001,
    ),
    true,
  );
  assert.equal(o.status, "Expired");
  createOrder(s, { ...request, expected: 149900 }, now + 610000, true);
  assert.ok(
    applyProof(s, o, proof(noticePayload, 200, active, event), now + 620000),
  );
  assert.equal(o.gateway.state, "review");
  assert.equal(o.payments.length, 0);
  assert.equal(o.status, "Expired");
  assert.equal(s.orders[0].status, "Pending Approval");
});

import { launchReady, staffTrial } from "../rental/launch";
import { rentalPdf } from "../rental/pdf";

test("launch prices and automatic kit holds respect the supplier turnaround for every duration", async () => {
  const handover = ist("2026-12-30", "10:00");
  const cfg = setup().config;
  Object.assign(cfg.settings, {
    manualFallback: false,
    earliest: "2026-12-30",
  });
  Object.assign(cfg.suppliers[0], {
    until: "2027-01-06",
    deadline: "2027-01-06T12:00:00+05:30",
  });
  Object.assign(cfg.addons[0], { approved: true, enabled: true });
  assert.equal(launchReady(cfg, now), true);
  for (const [i, price] of [
    999, 1899, 2799, 3699, 4599, 5399, 6199,
  ].entries()) {
    const s = setup();
    s.config = structuredClone(cfg);
    const days = i + 1;
    const input = {
      ...request,
      days,
      start: handover,
      addons: [{ id: "extra", count: 1 }],
      expected: (price + 250 * days) * 100,
    };
    const dates = () =>
      calendar(s, input, now, true).dates.flatMap((d) => d.times);
    assert.ok(dates().includes(handover));
    if (days === 7) assert.deepEqual(dates(), [handover]);
    createOrder(s, input, now, true);
    const o = s.orders[0];
    assert.equal(o.end, handover + days * day);
    assert.equal(o.units.length, 4);
    reserve(o, now);
    assert.equal(o.gateway!.amount, input.expected);
    assert.ok(!dates().includes(handover));
    expire(s, now + 11 * 60000);
    assert.ok(dates().includes(handover));
  }
  for (const flag of [
    "paused",
    "manualFallback",
    "gtaVerified",
    "policiesApproved",
    "deliveryEnabled",
  ] as const) {
    const changed = structuredClone(cfg);
    changed.settings[flag] = !changed.settings[flag];
    assert.equal(launchReady(changed, now), false);
  }
  cfg.suppliers[0].permission = false;
  assert.equal(launchReady(cfg, now), false);
  assert.equal(
    staffTrial({
      NODE_ENV: "production",
      VERCEL_ENV: "production",
      RENTAL_BOOKINGS_ENABLED: "staff",
    }),
    true,
  );
  assert.equal(
    staffTrial({
      NODE_ENV: "production",
      VERCEL_ENV: "preview",
      RENTAL_BOOKINGS_ENABLED: "staff",
    }),
    false,
  );
  const { o, s, g } = automatic();
  o.gateway = {
    ...g,
    state: "pending",
    deadline: now + 600000,
    id: providerID,
  };
  applyProof(
    s,
    o,
    {
      status: "success",
      transaction: "test",
      utr: "123456789012",
      amount: g.amount,
    },
    now + 1000,
  );
  assert.equal(o.status, "Confirmed");
  assert.equal(
    (await rentalPdf(o, "Receipt")).subarray(0, 4).toString(),
    "%PDF",
  );
});

import { NextRequest } from "next/server";
import { POST as rentalPost } from "../app/api/rentals/route";
test("guarded production order API requires email verification and performs one provider POST across retries", async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  const origin = "https://www.glodcore.in";
  Object.assign(process.env, {
    NODE_ENV: "production",
    VERCEL_ENV: "production",
    SITE_URL: origin,
    SUPABASE_URL: "https://ljmjxhjummdkqsyvjeaj.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "fixture",
    RESEND_API_KEY: "fixture",
    TICKET_EMAIL_FROM: "test@example.test",
    FAMGATEWAY_LIVE_ENABLED: "true",
    RENTAL_FAMGATEWAY_ENABLED: "true",
    RENTAL_BOOKINGS_ENABLED: "true",
    ESCAPE_UPI_ID: "merchant@fam",
    FAMGATEWAY_API_KEY: "fixture",
  });
  t.mock.method(Date, "now", () => now);
  const state = setup();
  state.revision = 5;
  Object.assign(state.config.settings, {
    manualFallback: false,
    earliest: "2026-12-30",
  });
  let sent = 0;
  const paths: string[] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (input: string, init: RequestInit) => {
      const path = new URL(input).pathname;
      const body = JSON.parse(String(init.body || "{}"));
      paths.push(path);
      if (
        path.endsWith("/consume_limit") ||
        path.endsWith("/rental_gateway_ready")
      )
        return Response.json(true);
      if (path.endsWith("/rental_read")) return Response.json(state);
      if (path.endsWith("/arena_customer_verify"))
        return Response.json("verified");
      if (path.endsWith("/rental_commit")) {
        assert.equal(body.expected, state.revision);
        Object.assign(state, body.payload);
        state.revision++;
        return Response.json(true);
      }
      if (path === "/api/create-order") {
        assert.equal(state.orders[0].gateway?.state, "creating");
        assert.equal(body.amount, 999);
        assert.equal(body.webhook_url, origin + "/api/famgateway/webhook");
        assert.equal(body.redirect_url, origin + "/payment");
        sent++;
        const reply = created("999.00");
        reply.data.amount = "999.00";
        return Response.json(reply);
      }
      throw Error("Unexpected fixture request");
    },
  );
  const input = {
    ...request,
    action: "order",
    start: ist("2026-12-30", "10:00"),
    requestKey: randomUUID(),
    paymentMode: "automatic",
  };
  const run = (extra: object = {}) =>
    rentalPost(
      new NextRequest(origin + "/api/rentals", {
        method: "POST",
        headers: { origin },
        body: JSON.stringify({ ...input, ...extra }),
      }),
    );
  assert.equal((await run({ paymentMode: "manual" })).status, 503);
  assert.equal((await run()).status, 409);
  assert.equal(sent, 0);
  assert.equal(state.orders.length, 0);
  const response = await run({
    emailProof: { nonce: "a".repeat(64), code: "123456" },
  });
  assert.equal(response.status, 200);
  assert.equal(state.orders[0].emailVerified, true);
  assert.equal(state.orders[0].gateway?.state, "pending");
  assert.deepEqual(await (await run()).json(), await response.json());
  assert.equal(sent, 1);
  assert.equal(
    paths.filter((p) => p.endsWith("/arena_customer_verify")).length,
    1,
  );
});
