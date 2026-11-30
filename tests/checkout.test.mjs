import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

test("checkout verifies amount and UTR, releases unpaid holds, and gates giveaway entry on recorded play", async () => {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);`);
    for (const migration of [
      "20261201000000_arena.sql",
      "20261201010000_checkout.sql",
    ]) {
      await db.exec(
        await readFile(
          new URL("../supabase/migrations/" + migration, import.meta.url),
          "utf8",
        ),
      );
    }
    const day = (
      await db.query(
        "select ((now() at time zone 'Asia/Kolkata')::date + 3)::text as date",
      )
    ).rows[0].date;
    await db.query(
      "update website_settings set value=jsonb_build_object('settings',jsonb_build_object('start',$1::text,'end',$1::text),'giveaway',jsonb_build_object('enabled',true,'permissions',true,'rules','30 minutes','opens',now()-interval '1 day','closes',now()+interval '1 day'))",
      [day],
    );
    async function book(plan, time, hash, total) {
      const { rows } = await db.query(
        "select * from arena_book_checkout($1,$2,'Test Player',$3,'+919876543210','','',$4,$4,true,$5,true)",
        [
          plan,
          day + "T" + time + ":00+05:30",
          hash + "@example.test",
          hash,
          total,
        ],
      );
      return rows[0];
    }
    const hold = await book("mini", "10:00", "hold", 9000);
    assert.equal(hold.payment_required, true);
    assert.equal(hold.phone, "+919876543210");
    await assert.rejects(book("minecraft", "10:00", "overlap", 5000), {
      code: "23P01",
    });
    await db.query(
      "update bookings set checkout_expires_at=now()-interval '1 second' where id=$1",
      [hold.id],
    );
    const booking = await book("mini", "10:00", "paid", 9000);
    assert.equal(
      (await db.query("select status from bookings where id=$1", [hold.id]))
        .rows[0].status,
      "expired",
    );
    await assert.rejects(
      db.query("select arena_admin_booking($1,'received',null)", [booking.id]),
      /verification required/i,
    );
    await db.exec("select arena_submit_upi('paid','123456789012')");
    const verify = (id, amount, ref) =>
      db.query("select arena_review_upi($1,null,true,$2,$3)", [
        id,
        amount,
        ref,
      ]);
    await assert.rejects(
      verify(booking.id, 8999, "123456789012"),
      /does not match/i,
    );
    await assert.rejects(
      verify(booking.id, 9000, "123456789013"),
      /does not match/i,
    );
    await verify(booking.id, 9000, "123456789012");
    assert.deepEqual(
      (
        await db.query("select payment,status from bookings where id=$1", [
          booking.id,
        ])
      ).rows[0],
      { payment: "received", status: "confirmed" },
    );
    const next = await book("mini", "12:00", "other", 9000);
    await db.exec("select arena_submit_upi('other','123456789012')");
    await assert.rejects(verify(next.id, 9000, "123456789012"), {
      code: "23505",
    });
    await assert.rejects(db.exec("select arena_enter_after_play('paid')"), {
      code: "42501",
    });
    await db.query(
      "update bookings set status='completed',session_start=now()-interval '30 minutes',session_end=now()-interval '1 minute' where id=$1",
      [booking.id],
    );
    await assert.rejects(db.exec("select arena_enter_after_play('paid')"), {
      code: "42501",
    });
    await db.query(
      "update bookings set session_start=now()-interval '31 minutes',session_end=now()-interval '1 minute' where id=$1",
      [booking.id],
    );
    await db.exec("select arena_enter_after_play('paid')");
    await assert.rejects(db.exec("select arena_enter_after_play('paid')"), {
      code: "23505",
    });
    await db.exec("set role anon");
    await assert.rejects(
      db.exec("select arena_submit_upi('paid','123456789012')"),
      { code: "42501" },
    );
  } finally {
    await db.close();
  }
});
