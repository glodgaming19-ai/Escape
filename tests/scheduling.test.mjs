import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

test("booking migration enforces duration, IST, cross-platform conflicts and private access", async () => {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
  create schema auth; create table auth.users(id uuid primary key);
  create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);`);
    await db.exec(
      await readFile(
        new URL(
          "../supabase/migrations/20261201000000_arena.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    const future = (await db.query("select (current_date + 4)::text as day"))
      .rows[0].day;
    const next = (await db.query("select (current_date + 5)::text as day"))
      .rows[0].day;
    await db.query(
      "update website_settings set value=jsonb_build_object('settings',jsonb_build_object('start',$1::text,'end',$2::text))",
      [future, next],
    );
    const slots = (
      await db.query("select * from arena_slots($1,$2)", [future, "ultimate"])
    ).rows;
    assert.equal(slots.length, 29);
    assert.equal(slots[0].starts_at.toISOString().slice(11, 16), "04:30");
    assert.equal(slots.at(-1).ends_at.toISOString().slice(11, 16), "16:30");
    const book = (plan, start, ref, expected = null) =>
      db.query("select * from arena_book($1,$2,$3,$4,$5,$6,$7,$8,true,$9)", [
        plan,
        start,
        "Test Player",
        ref + "@example.org",
        "",
        "",
        "hash-" + ref,
        ref,
        expected,
      ]);
    const start = (h, m = "00") => future + "T" + h + ":" + m + ":00+05:30";
    const tx = await Promise.allSettled([
      book("marathon", start("14"), "race-a"),
      book("minecraft", start("14"), "race-b"),
    ]);
    assert.equal(tx.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(tx.find((r) => r.status === "rejected").reason.code, "23P01");
    await assert.rejects(book("mini", start("14", "45"), "partial"), {
      code: "23P01",
    });
    await assert.rejects(book("ultimate", start("18"), "late"), {
      code: "23P01",
    });
    await assert.rejects(book("quick", start("20"), "stale-price", 4900), {
      code: "22023",
    });
    await book("quick", start("20"), "valid", 5000);
    assert.deepEqual(
      (
        await db.query("select * from arena_days($1,$2,$3)", [
          future,
          next,
          "quick",
        ])
      ).rows,
      [
        { day: future, available: true },
        { day: next, available: true },
      ],
    );
    const [{ total, minutes, status, payment }] = (
      await db.query(
        "select total,minutes,status,payment from bookings where reference='valid'",
      )
    ).rows;
    assert.deepEqual(
      [total, minutes, status, payment],
      [5000, 15, "pending", "unpaid"],
    );
    await assert.rejects(
      db.query(
        "insert into resource_reservations(period,kind) values(tstzrange($1,$2,'[)'),'giveaway')",
        [start("20"), start("21")],
      ),
      { code: "23P01" },
    );
    const [{ id }] = (
      await db.query("select id from bookings where reference='valid'")
    ).rows;
    const admin = (action, start = null) =>
      db.query("select arena_admin_booking($1,$2,null,$3)", [
        id,
        action,
        start,
      ]);
    await assert.rejects(admin("rescheduled", start("14", "30")), {
      code: "23P01",
    });
    await admin("rescheduled", start("20", "15"));
    assert.equal(
      (await db.query("select status from bookings where id=$1", [id])).rows[0]
        .status,
      "pending",
    );
    await admin("confirmed");
    await admin("received");
    await assert.rejects(admin("received"), /Invalid payment state/);
    await admin("refunded");
    assert.deepEqual(
      (await db.query("select amount from payments order by id")).rows.map(
        (r) => r.amount,
      ),
      [5000, -5000],
    );
    await admin("cancelled");
    assert.equal(
      (
        await db.query(
          "select count(*)::int n from resource_reservations where booking_id=$1",
          [id],
        )
      ).rows[0].n,
      0,
    );
    await assert.rejects(
      db.query("select arena_enter('Test Player','player@example.org')"),
      { code: "22023" },
    );
    await db.exec(`update website_settings set value=value||jsonb_build_object('giveaway',
      jsonb_build_object('enabled',true,'permissions',true,'rules','Free entry','opens',now()-interval '1 day','closes',now()+interval '1 hour'))`);
    await db.query("select arena_enter('Test Player','player@example.org')");
    await assert.rejects(
      db.query("select arena_enter('Test Player','PLAYER@example.org')"),
      { code: "23505" },
    );
    await db.exec(`update giveaway_entries set status='verified';
      update website_settings set value=jsonb_set(value,'{giveaway,closes}',to_jsonb(now()-interval '1 minute'))`);
    await db.query("select arena_draw(null)");
    const [{ id: draw }] = (await db.query("select id from giveaway_draws"))
      .rows;
    const reservePrize = (from, to) =>
      db.query("select arena_confirm_draw($1,$2,$3,null)", [draw, from, to]);
    await assert.rejects(reservePrize(start("14"), start("15")), {
      code: "23P01",
    });
    await reservePrize(start("19"), start("20"));
    assert.equal(
      (await db.query("select confirmed from giveaway_draws")).rows[0]
        .confirmed,
      true,
    );
    await db.exec("set role anon");
    await assert.rejects(db.query("select * from bookings"), { code: "42501" });
    await assert.rejects(
      db.query("select * from arena_slots($1,$2)", [future, "quick"]),
      { code: "42501" },
    );
    await db.exec("reset role");
    assert.equal(
      (await db.query("select count(*)::int n from bookings")).rows[0].n,
      2,
    );
  } finally {
    await db.close();
  }
});
