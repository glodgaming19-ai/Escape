import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

test("rental availability, equipment, custody and protected checkout holds", async () => {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  const q = (sql, params = []) => db.query(sql, params);
  const row = async (sql, params) => (await q(sql, params)).rows[0];
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);`);
    const files = (await readdir(migrations))
      .filter((name) => name.endsWith(".sql"))
      .sort();
    const migration15 = files.findIndex((file) =>
      file.endsWith("_rental_availability.sql"),
    );
    for (const file of files.slice(0, migration15))
      await db.exec(await readFile(new URL(file, migrations), "utf8"));
    const { dates } = await row(
      `select array_agg(((now() at time zone 'Asia/Kolkata')::date+n)::text) dates from generate_series(0,10) n`,
    );
    const [
      today,
      before,
      first,
      closed,
      full,
      rentalDay,
      following,
      last,
      after,
      alternate,
      extra,
    ] = dates;
    const config = {
      start: first,
      end: last,
      open: 600,
      close: 1320,
      closed: [closed],
      overnight: false,
      buffer: 0,
    };
    const settings = (value) =>
      q(
        "update website_settings set value=jsonb_build_object('settings',$1::jsonb)",
        [value],
      );
    await settings(config);
    const clock = (day, t) => day + "T" + t + ":00+05:30";
    const legacy = await row("select arena_slot_at($1,'ps5-24h') as result", [
      clock(rentalDay, "16:30"),
    ]);
    assert.equal(legacy.result.state, "unavailable");
    const historical = await row(
      "select * from arena_book('minecraft',$1,'Legacy Player','legacy@example.test','','','legacy-key','LEGACY-KEEP',true,5000)",
      [clock(first, "13:45")],
    );
    await db.exec(
      await readFile(new URL(files[migration15], migrations), "utf8"),
    );

    assert.deepEqual(
      await row(
        "select b.booking_mode,r.resources::text resources from bookings b join resource_reservations r on r.booking_id=b.id where b.id=$1",
        [historical.id],
      ),
      { booking_mode: "session", resources: "{[2,4)}" },
    );
    const quote = async (plan, start) =>
      (
        await row("select arena_availability_at($1,$2) as result", [
          plan,
          start,
        ])
      ).result;
    const day = async (plan, date) =>
      (
        await row("select arena_availability_day($1,$2) as result", [
          plan,
          date,
        ])
      ).result;
    const next = async (plan, from) =>
      (
        await row("select arena_availability_next($1,$2) as result", [
          plan,
          from,
        ])
      ).result;
    assert.equal((await day("quick", before)).reason, "outside_period");
    assert.equal((await day("quick", after)).reason, "outside_period");
    assert.equal((await day("quick", first)).reason, null);
    assert.equal((await next("quick", today)).day, first);
    assert.equal((await day("quick", closed)).reason, "closed");
    await q(
      "insert into resource_reservations(period,kind) values(tstzrange($1,$2,'[)'),'blocked')",
      [clock(full, "10:00"), clock(full, "22:00")],
    );
    assert.equal((await day("quick", full)).reason, "booked");
    assert.equal((await next("quick", full)).day, rentalDay);
    assert.equal(
      (await quote("quick", clock(first, "09:45"))).reason,
      "outside_hours",
    );
    assert.equal(
      (await quote("mini", clock(first, "21:45"))).reason,
      "duration",
    );
    assert.equal(
      (await quote("quick", clock(today, "01:00"))).reason,
      "outside_period",
    );
    const pastStart = await row(
      "select date_trunc('minute',now()-interval '3 minutes')::text stamp,((now() at time zone 'Asia/Kolkata')::date-1)::text first",
    );
    await settings({ ...config, start: pastStart.first });
    assert.equal((await quote("quick", pastStart.stamp)).reason, "past");
    await settings(config);
    await q("update gaming_packages set available_from=$1 where id='quick'", [
      rentalDay,
    ]);
    assert.equal((await day("quick", first)).reason, "package_unavailable");
    await q("update gaming_packages set available_from=null where id='quick'");

    await settings({
      ...config,
      rental: {
        start: rentalDay,
        end: alternate,
        pickupOpen: 840,
        pickupClose: 1380,
        returnOpen: 930,
        returnClose: 1410,
      },
    });
    assert.equal((await day("ps5-24h", first)).reason, "outside_period");
    assert.equal(
      (await quote("ps5-24h", clock(rentalDay, "15:00"))).reason,
      "return_hours",
    );
    const pickup = clock(rentalDay, "16:37");
    const available = await quote("ps5-24h", pickup);
    assert.equal(available.state, "available");
    assert.equal(
      Date.parse(available.ends_at) - Date.parse(available.starts_at),
      86400000,
    );
    assert.equal(
      Date.parse(available.ends_at),
      Date.parse(clock(following, "16:37")),
    );
    assert.equal(
      (await quote("ps5-24h", clock(alternate, "22:15"))).state,
      "available",
    );
    assert.equal(
      Date.parse((await quote("ps5-24h", clock(alternate, "22:15"))).ends_at),
      Date.parse(clock(extra, "22:15")),
    );

    const { id: actor } = await row(
      "insert into auth.users values(gen_random_uuid()) returning id",
    );
    await q("insert into profiles(id,role) values($1,'admin')", [actor]);
    const desk = async (ref, plan, start, details = {}) =>
      row("select * from arena_front_desk_book($1,$2)", [
        {
          reference: ref,
          hash: ref + "-private",
          start,
          method: "later",
          name: "Test Walk-in",
          plan,
          delivery: "in_person",
          ...details,
        },
        actor,
      ]);
    const rental = await desk("RENT-PAID", "ps5-24h", pickup, {
      method: "cash",
      received: 199900,
    });
    assert.equal(rental.booking_mode, "rental");
    assert.equal(rental.email, null);
    assert.equal(rental.payment, "received");
    assert.ok(
      await row("select code from gaming_tickets where booking_id=$1", [
        rental.id,
      ]),
    );
    await assert.rejects(
      desk("RENT-COLLIDE", "ps5-24h", clock(following, "16:00")),
      { code: "P1402", detail: "conflict" },
    );
    await assert.rejects(
      desk("PS5-COLLIDE", "quick", clock(following, "11:00")),
      { code: "P1402", detail: "rented" },
    );
    const pc = await desk(
      "PC-ALLOWED",
      "minecraft",
      clock(following, "11:00"),
      { email: "optional@example.test" },
    );
    assert.equal(pc.email, "optional@example.test");
    assert.equal(pc.delivery_preference, null);
    await assert.rejects(
      desk("PC-CONFLICT", "minecraft", clock(following, "11:30")),
      { code: "P1402", detail: "conflict" },
    );
    await assert.rejects(
      desk("EMAIL-NONE", "quick", clock(first, "10:00"), { delivery: "email" }),
      { code: "P1403" },
    );
    await assert.rejects(
      desk("WA-NONE", "quick", clock(first, "10:00"), { delivery: "whatsapp" }),
      { code: "P1403" },
    );

    await assert.rejects(
      desk("OVERRIDE-BLOCKED", "quick", clock(before, "09:00")),
      { code: "P1402", detail: "outside_period" },
    );
    const override = await desk("OVERRIDE", "quick", clock(before, "09:00"), {
      overrideReason: "Staff-approved photographer visit",
    });
    assert.equal(override.schedule_override, true);
    assert.ok(
      await row(
        "select action from audit_logs where target='OVERRIDE' and action like 'booking schedule override%'",
      ),
    );
    await assert.rejects(
      desk("OVERRIDE-CONFLICT", "minecraft", clock(before, "09:05"), {
        overrideReason: "Staff exception",
      }),
      { code: "P1402", detail: "conflict" },
    );

    await q("select arena_admin_booking($1,'cancelled',$2,null)", [
      override.id,
      actor,
    ]);
    const awaiting = await desk("RENT-EXP", "ps5-24h", clock(last, "16:30"), {
      method: "famgateway",
    });
    await q(
      "update bookings set checkout_expires_at=now()-interval '1 second' where id=$1",
      [awaiting.id],
    );
    await q("select arena_expire_checkout()");
    assert.equal(
      (await quote("ps5-24h", clock(last, "16:30"))).state,
      "available",
    );
    assert.equal(
      (await row("select status from bookings where id=$1", [awaiting.id]))
        .status,
      "expired",
    );
    assert.ok(
      await row("select id from resource_reservations where booking_id=$1", [
        rental.id,
      ]),
    );

    // Add a paid pickup already in its handover window. The clock-independent
    // overdue fixture represents a return that was missed on a prior day.
    const seed = async (ref, overdue) =>
      row(
        `insert into bookings(reference,tracking_hash,name,plan_name,platform,minutes,base_price,discount,total,
      starts_at,ends_at,status,payment,booking_mode,rental_collected_at)
      values($1,$1,'Seed rental','PS5 rental','ps5',1440,100,0,100,
       (now()-case when $2 then interval '25 hours' else interval '5 minutes' end),
       (now()+case when $2 then interval '-1 hour' else interval '23 hours 55 minutes' end),
       'confirmed','received','rental',case when $2 then now()-interval '25 hours' end) returning id,starts_at,ends_at`,
        [ref, overdue],
      );
    const ready = await seed("RENT-HANDOVER", false);
    await q(
      "insert into resource_reservations(booking_id,period,kind) values($1,tstzrange($2,$3,'[)'),'booking')",
      [ready.id, ready.starts_at, ready.ends_at],
    );
    const scanned = await row(
      "select arena_ticket_scan('RENT-HANDOVER',true,null,$1,null) result",
      [actor],
    );
    assert.equal(scanned.result.state, "rental_ticket");
    await q("select arena_manage_rental($1,'ready',$2)", [ready.id, actor]);
    await q("select arena_manage_rental($1,'collect',$2)", [ready.id, actor]);
    assert.ok(
      (
        await row("select rental_collected_at from bookings where id=$1", [
          ready.id,
        ])
      ).rental_collected_at,
    );
    assert.ok(
      (
        await row(
          "select redeemed_at from gaming_tickets where booking_id=$1",
          [ready.id],
        )
      ).redeemed_at,
    );
    await assert.rejects(
      q("update bookings set status='cancelled' where id=$1", [ready.id]),
      /physical pickup and return/,
    );
    await q("select arena_manage_rental($1,'return',$2)", [ready.id, actor]);
    assert.ok(
      (
        await row("select rental_returned_at from bookings where id=$1", [
          ready.id,
        ])
      ).rental_returned_at,
    );
    const missing = await seed("RENT-OVERDUE", true);
    assert.equal(
      (await quote("quick", clock(first, "11:00"))).reason,
      "rented",
    );
    assert.equal(
      (await quote("minecraft", clock(first, "11:00"))).state,
      "available",
    );
    await assert.rejects(
      desk("RENT-PHYSICAL-FAIL", "ps5-24h", clock(alternate, "16:30"), {
        overrideReason: "Staff test exception",
      }),
      { code: "P1402", detail: "rented" },
    );
    await q("select arena_manage_rental($1,'return',$2)", [missing.id, actor]);
    assert.equal(
      (await quote("quick", clock(first, "11:00"))).state,
      "available",
    );
    await db.exec("set role anon");
    await assert.rejects(
      q("select arena_manage_rental($1,'return',$2)", [missing.id, actor]),
      { code: "42501" },
    );
  } finally {
    await db.close();
  }
});
