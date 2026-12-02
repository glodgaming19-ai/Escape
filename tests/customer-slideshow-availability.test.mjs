import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import {
  eligibleOffers,
  initialOffer,
  nextOffer,
  slideshowDefaults,
} from "../lib/slideshow.ts";

test("scheduled, disabled and archived offers are filtered before choosing the default", () => {
  const now = Date.parse("2026-12-03T12:00:00+05:30");
  const offer = {
    title: "Ordinary",
    text: "PS5",
    image: "/hero.webp",
    button: "Book",
    href: "/book",
    active: true,
  };
  const rows = [
    { ...offer, active: false, featured: true },
    offer,
    { ...offer, title: "Offers only", home: false },
    { ...offer, title: "Ended", end: "2026-12-03T12:00:00+05:30" },
    { ...offer, title: "Scheduled", start: "2026-12-04T00:00:00+05:30" },
    { ...offer, title: "Archived", archived: true },
  ];
  assert.deepEqual(
    eligibleOffers(rows, "home", now).map((item) => item.title),
    ["Ordinary"],
  );
  const offers = eligibleOffers(rows, "offers", now);
  assert.equal(initialOffer(offers), 0);
  assert.equal(initialOffer([offer, { ...offer, featured: true }]), 1);
  assert.equal(nextOffer(2, 1, 3, true), 0);
  assert.equal(nextOffer(2, 1, 3, false), 2);
  assert.equal(nextOffer(0, -1, 3, true), 2);
  assert.equal(slideshowDefaults.seconds, 6.2);
});

test("portal codes expire, are single-use and limited, and availability keeps authoritative candidates", async () => {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  const q = async (sql, args) => (await db.query(sql, args)).rows[0];
  const root = new URL("../supabase/migrations/", import.meta.url);
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);`);
    for (const file of (await readdir(root))
      .filter((name) => name.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(new URL(file, root), "utf8"));
    assert.equal(
      (await q("select arena_customer_challenge('first','hash1') as ok")).ok,
      true,
    );
    assert.equal(
      (await q("select arena_customer_challenge('first','hash2') as ok")).ok,
      false,
    );
    for (let i = 0; i < 5; i++)
      assert.equal(
        (
          await q(
            "select arena_customer_verify('first','wrong','a@example.test','session1') as value",
          )
        ).value,
        null,
      );
    assert.equal(
      (
        await q(
          "select arena_customer_verify('first','hash1','a@example.test','session1') as value",
        )
      ).value,
      null,
    );
    await q("select arena_customer_challenge('second','valid')");
    assert.ok(
      (
        await q(
          "select arena_customer_verify('second','valid','b@example.test','session2') as value",
        )
      ).value,
    );
    assert.equal(
      (
        await q(
          "select arena_customer_verify('second','valid','b@example.test','session3') as value",
        )
      ).value,
      null,
    );
    await q("select arena_customer_challenge('third','expired')");
    await db.exec(
      "update arena_customer_challenges set expires_at=now()-interval '1 second' where email_key='third'",
    );
    assert.equal(
      (
        await q(
          "select arena_customer_verify('third','expired','c@example.test','session4') as value",
        )
      ).value,
      null,
    );
    const perms =
      await q(`select has_table_privilege('anon','arena_customer_sessions','SELECT') as read,
      has_function_privilege('authenticated','arena_owned_bookings(text,text)','EXECUTE') as owns`);
    assert.deepEqual(perms, { read: false, owns: false });
    const { start, finish } = await q(
      "select ((now() at time zone 'Asia/Kolkata')::date+1)::text start, ((now() at time zone 'Asia/Kolkata')::date+14)::text finish",
    );
    await db.query(
      `update website_settings set value=jsonb_set(value,'{settings}',coalesce(value->'settings','{}'::jsonb)||$1::jsonb)`,
      [
        {
          start,
          end: finish,
          open: 600,
          close: 1320,
          available: true,
          closed: [],
          paused: false,
          maintenance: false,
          rental: null,
          maxAdvance: null,
        },
      ],
    );
    const normal = (
      await q("select arena_availability_day('quick',$1) as day", [start])
    ).day;
    assert(normal.slots.length > 10);
    assert.deepEqual(
      (
        await q(
          "select (arena_read_availability('day','quick',$1)->'data')-'next'::text as day",
          [start],
        )
      ).day,
      normal,
    );
    const { calendar } = await q(
      "select arena_read_availability('calendar','quick',$1,$2)->'data' as calendar",
      [start, finish],
    );
    assert.equal(calendar.days.length, 14);
    assert.deepEqual(calendar.next.slots[0], normal.slots[0]);
    const rental = (
      await q("select arena_availability_day('ps5-24h',$1) as day", [start])
    ).day;
    assert.deepEqual(
      (
        await q(
          "select (arena_read_availability('day','ps5-24h',$1)->'data')-'next'::text as day",
          [start],
        )
      ).day,
      rental,
    );
    await db.query(
      `insert into bookings(reference,tracking_hash,name,email,plan_id,plan_name,platform,minutes,base_price,discount,total,starts_at,ends_at)
      values('ESC-TEST-FIRST','a','First','Exact_One@example.test','quick','Quick Play','ps5',15,4900,0,4900,$1,$2),
            ('ESC-TEST-SECOND','b','Second','exactXone@example.test','quick','Quick Play','ps5',15,4900,0,4900,$1,$2)`,
      [normal.slots[0].starts_at, normal.slots[0].ends_at],
    );
    const { count } = await q(
      "select count(*)::int as count from arena_owned_bookings('exact_one@example.test','ESC-TEST-FIRST')",
    );
    assert.equal(count, 1);
    assert.equal(
      (
        await q(
          "select count(*)::int as count from arena_owned_bookings('exact_one@example.test','ESC-TEST-SECOND')",
        )
      ).count,
      0,
    );
  } finally {
    await db.close();
  }
});
