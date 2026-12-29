import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

test("expanded packages, shared display, coupons, verified tickets, sessions and reconciliation", async () => {
  const db = new PGlite({ extensions: { btree_gist, pgcrypto } });
  const q = (text, values = []) => db.query(text, values);
  const first = async (text, values = []) => (await q(text, values)).rows[0];
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit int,allowed_mime_types text[]);`);
    const folder = new URL("../supabase/migrations/", import.meta.url);
    for (const name of (await readdir(folder))
      .filter((n) => n.endsWith(".sql"))
      .sort()) {
      const sql = await readFile(new URL(name, folder), "utf8");
      await db.exec(sql);
      if (name.endsWith("_front_desk_operations.sql")) {
        const payment = sql
          .split("create function arena_record_offline_payment")[1]
          .split("create function arena_reverse_offline_payment")[0];
        await db.exec(
          "create function arena_record_offline_payment_baseline" + payment,
        );
        const body = sql
          .split("create function arena_front_desk_book")[1]
          .split("create function arena_infrastructure_health")[0];
        await db.exec(
          "create function arena_front_desk_baseline" +
            body.replace(
              "arena_record_offline_payment(",
              "arena_record_offline_payment_baseline(",
            ),
        );
      }
    }
    const { start, day, next, isostart } =
      await first(`select ((now() at time zone 'Asia/Kolkata')::date-1)::text start,
      ((now() at time zone 'Asia/Kolkata')::date+3)::text as "day",
      ((now() at time zone 'Asia/Kolkata')::date+4)::text as "next",
      (date_trunc('minute',now())+interval '7 minutes')::text isostart`);
    await q(
      "update website_settings set value=jsonb_build_object('settings',jsonb_build_object('start',$1::text,'end',$2::text,'open',0,'close',1440))",
      [start, next],
    );
    const prices = (
      await q(
        "select minutes,price from gaming_packages where platform='ps5' order by minutes",
      )
    ).rows.map((r) => [r.minutes, r.price]);
    assert.deepEqual(prices, [
      [15, 4900],
      [30, 8900],
      [60, 17000],
      [120, 32000],
      [180, 47000],
      [240, 62000],
      [300, 77000],
      [360, 89900],
      [480, 114900],
      [600, 139900],
      [720, 159900],
      [1440, 199900],
    ]);
    assert.equal(
      (await first("select price from gaming_packages where id='minecraft'"))
        .price,
      5000,
    );
    await q(
      "update gaming_packages set booking_mode='session' where id='ps5-24h'",
    );
    const clock = (time, date = day) => date + "T" + time + ":00+05:30";
    const slot = async (plan, time, date) =>
      (
        await first("select arena_slot_at($1,$2) as slot", [
          clock(time, date),
          plan,
        ])
      ).slot;
    assert.equal((await slot("ps5-24h", "10:00")).state, "unavailable");
    assert.equal((await slot("ps5-24h", "00:00")).state, "unavailable");
    await db.exec(
      "update website_settings set value=jsonb_set(value,'{settings,overnight}','true')",
    );
    const overnight = await slot("ps5-24h", "10:13");
    assert.equal(overnight.state, "available");
    assert.equal(
      Date.parse(overnight.ends_at) - Date.parse(overnight.starts_at),
      86400000,
    );
    assert.equal((await slot("ps5-24h", "10:00", next)).state, "unavailable");
    const book = async (plan, time, ref, amount, coupon = "") =>
      first(
        "select * from arena_book_with_coupon($1,$2,'Player',$3,'+919876543210','','',$4,$4,true,$5,true,$6)",
        [plan, time, ref + "@example.test", ref, amount, coupon],
      );
    await book("ps5-24h", clock("10:13"), "overnight", 199900);
    assert.equal((await slot("minecraft", "09:00", next)).state, "pending");
    await assert.rejects(
      book("minecraft", clock("09:00", next), "conflict", 5000),
      { code: "23P01" },
    );
    await db.exec(
      "insert into coupons(id,kind,value,max_uses,plan_id) values('ESC10','percent',10,1,'mini')",
    );
    assert.equal(
      (await first("select arena_coupon_quote('mini','ESC10') quote")).quote
        .total,
      8010,
    );
    await book("mini", clock("13:00", next), "discounted", 8010, "ESC10");
    await assert.rejects(
      book("mini", clock("13:30", next), "duplicate-discount", 8010, "ESC10"),
      { code: "22023" },
    );

    const orphan = await book("quick", clock("16:30", next), "orphan", 4900);
    await q("select arena_gateway_prepare($1)", [orphan.id]);
    const journal = async (purpose, target, amount, order) =>
      (
        await first(
          `insert into gateway_checkout_attempts(id,purpose,target_id,amount,state,provider_order_id,provider_http_status)
         values(gen_random_uuid(),$1,$2,$3,'identified',$4,200) returning id`,
          [purpose, target, amount, order],
        )
      ).id;
    const failed = async (id, order, stage, field, mayExist = true) =>
      (
        await first(
          "select arena_checkout_fail($1,$2,200,'success',$3,$4,'test_failure',$5) as state",
          [id, order, stage, field, mayExist],
        )
      ).state;
    const attach = (id) =>
      q(
        "select arena_checkout_attach($1,now()+interval '4 minutes','upi://pay?test=1')",
        [id],
      );

    const attachAdjusted = (id, payable) =>
      q(
        "select arena_checkout_attach($1,now()+interval '10 minutes','upi://pay?test=1',$2)",
        [id, payable],
      );
    const settle = async (order, amount, payable, reference) =>
      (
        await first(
          "select arena_gateway_reconcile_amounts($1,$2,$3,$4,'webhook') as state",
          [order, amount, payable, reference],
        )
      ).state;

    const orphanAttempt = await journal(
      "booking",
      orphan.id,
      4900,
      "fg_ORPHAN01",
    );
    assert.equal(
      await failed(
        orphanAttempt,
        "fg_ORPHAN01",
        "response validation",
        "upi_intent cu",
      ),
      "orphan",
    );
    assert.equal((await slot("quick", "16:30", next)).state, "available");
    assert.deepEqual(
      await first(
        "select state,provider_http_status,failed_validation from gateway_checkout_attempts where id=$1",
        [orphanAttempt],
      ),
      {
        state: "orphan",
        provider_http_status: 200,
        failed_validation: "upi_intent cu",
      },
    );
    assert.equal(
      await first(
        "select order_id from gateway_orders where order_id='fg_ORPHAN01'",
      ),
      undefined,
    );
    await assert.rejects(attach(orphanAttempt), /not ready/);
    const retry = await book(
      "quick",
      clock("16:30", next),
      "orphan-retry",
      4900,
    );
    const unknown = (
      await first(
        "insert into gateway_checkout_attempts(id,purpose,target_id,amount) values(gen_random_uuid(),'booking',$1,4900) returning id",
        [retry.id],
      )
    ).id;
    assert.equal(
      await failed(unknown, null, "provider request", null),
      "unknown",
    );
    assert.equal((await slot("quick", "16:30", next)).state, "available");

    const paid = await book("mini", isostart, "paid", 8900);
    await q("select arena_gateway_prepare($1)", [paid.id]);
    const paidAttempt = await journal("booking", paid.id, 8900, "fg_PAID0001");
    await assert.rejects(attachAdjusted(paidAttempt, 9000), /routing amount/);
    await attachAdjusted(paidAttempt, 8901);
    await attachAdjusted(paidAttempt, 8901);
    assert.deepEqual(
      await first(
        "select amount,payable_amount,expires_at>now()+interval '9 minutes' as ten_minutes from gateway_orders where order_id='fg_PAID0001'",
      ),
      { amount: 8900, payable_amount: 8901, ten_minutes: true },
    );
    assert.equal(
      await failed(paidAttempt, "fg_PAID0001", "order attachment", null),
      "attached",
    );
    assert.equal(
      (await first("select status from bookings where id=$1", [paid.id]))
        .status,
      "pending",
    );
    await assert.rejects(
      q("select arena_submit_upi('paid','111111111111')"),
      /provider verification/,
    );
    await assert.rejects(
      q("select arena_admin_booking($1,'received',null,null)", [paid.id]),
      /UPI payment verification required/,
    );
    assert.equal(
      await first("select amount from payments where booking_id=$1", [paid.id]),
      undefined,
    );
    const reconcile = async (order, amount, reference) =>
      (
        await first(
          "select arena_gateway_reconcile($1,$2,$3,'webhook') as state",
          [order, amount, reference],
        )
      ).state;
    assert.equal(
      await settle("fg_PAID0001", 8900, 8901, "111111111111"),
      "verified",
    );
    assert.equal(
      await settle("fg_PAID0001", 8900, 8901, "111111111111"),
      "verified",
    );
    assert.equal(
      (
        await first(
          "select count(*)::int n from payments where booking_id=$1",
          [paid.id],
        )
      ).n,
      1,
    );
    assert.equal(
      (
        await first("select amount from payments where booking_id=$1", [
          paid.id,
        ])
      ).amount,
      8900,
    );
    const ticket = await first(
      "select * from gaming_tickets where booking_id=$1",
      [paid.id],
    );
    assert.match(ticket.code, /^[a-f0-9]{64}$/);
    const scan = async (value, redeem, early) =>
      (
        await first("select arena_ticket_lookup($1,$2,$3,null) result", [
          value,
          redeem,
          early,
        ])
      ).result.state;
    assert.equal(await scan("invalid", true, true), "invalid");
    assert.equal(await scan(ticket.code, true, false), "wrong_time");
    const attempts = await Promise.all([
      scan(ticket.code, true, true),
      scan(ticket.code, true, true),
    ]);
    assert.deepEqual(attempts.sort(), ["activated", "redeemed"]);
    await q("select arena_live_action($1,'pause',null,null,'')", [paid.id]);
    assert.ok(
      (
        await first("select session_paused_at from bookings where id=$1", [
          paid.id,
        ])
      ).session_paused_at,
    );
    await q("select arena_live_action($1,'resume',null,null,'')", [paid.id]);
    const extension = (
      await first(
        "select arena_offer_extension($1,'quick','extension-secret',null) quote",
        [paid.id],
      )
    ).quote;
    const cancelledExtension = await journal(
      "extension",
      extension.id,
      4900,
      "fg_EXTRA000",
    );
    assert.equal(
      await failed(cancelledExtension, "fg_EXTRA000", "order attachment", null),
      "orphan",
    );
    assert.equal(
      (
        await first("select state from extension_requests where id=$1", [
          extension.id,
        ])
      ).state,
      "expired",
    );
    const replacementExtension = (
      await first(
        "select arena_offer_extension($1,'quick','new-extension-secret',null) quote",
        [paid.id],
      )
    ).quote;
    await q(
      "update extension_requests set prior_end=now()+interval '8 minutes' where id=$1",
      [replacementExtension.id],
    );
    await q(
      "update bookings set session_end=(select prior_end from extension_requests where id=$1) where id=$2",
      [replacementExtension.id, paid.id],
    );
    await attachAdjusted(
      await journal("extension", replacementExtension.id, 4900, "fg_EXTRA001"),
      4902,
    );
    assert.equal(
      (
        await first(
          "select expires_at=prior_end as capped from extension_requests where id=$1",
          [replacementExtension.id],
        )
      ).capped,
      true,
    );
    assert.equal(
      await settle("fg_EXTRA001", 4900, 4902, "111111111112"),
      "verified",
    );
    const session = await first(
      "select minutes,total,status,session_end from bookings where id=$1",
      [paid.id],
    );
    assert.deepEqual(
      [session.minutes, session.total, session.status],
      [45, 13800, "started"],
    );
    await q(
      "update bookings set session_end=now()+interval '30 seconds' where id=$1",
      [paid.id],
    );
    await db.exec("select arena_session_tick(); select arena_session_tick()");
    assert.equal(
      (
        await first(
          "select count(*)::int n from notifications where event_key like $1",
          [paid.id + ":%"],
        )
      ).n,
      3,
    );
    await q("select arena_live_action($1,'complete',null,null,'')", [paid.id]);
    assert.equal(
      (await first("select status from bookings where id=$1", [paid.id]))
        .status,
      "completed",
    );

    const late = await book("mini", clock("15:00", next), "late", 8900);
    await q("select arena_gateway_prepare($1)", [late.id]);
    await q(
      "select arena_gateway_attach($1,'fg_LATE0001',8900,now()+interval '4 minutes','upi://pay?test=1')",
      [late.id],
    );
    await q(
      "update bookings set checkout_expires_at=now()-interval '1 second' where id=$1",
      [late.id],
    );
    await db.exec("select arena_expire_checkout()");
    await book("minecraft", clock("15:00", next), "replacement", 5000);
    assert.equal(
      await reconcile("fg_LATE0001", 8900, "111111111113"),
      "review",
    );
    assert.equal(
      (await first("select payment from bookings where id=$1", [late.id]))
        .payment,
      "unpaid",
    );
    for (const [index, amounts] of [
      [0, [4900, null]],
      [1, [4901, 4901]],
      [2, [4900, 4902]],
    ]) {
      const id = "fg_MISMATCH" + index;
      const attempt = await book(
        "quick",
        clock(["18:00", "18:30", "19:00"][index], next),
        "mismatch" + index,
        4900,
      );
      await q("select arena_gateway_prepare($1)", [attempt.id]);
      await attachAdjusted(
        await journal("booking", attempt.id, 4900, id),
        4901,
      );
      assert.equal(
        await settle(id, ...amounts, "22222222222" + index),
        "review",
      );
      assert.equal(
        (await first("select payment from bookings where id=$1", [attempt.id]))
          .payment,
        "unpaid",
      );
      assert.equal(
        await first(
          "select booking_id from gaming_tickets where booking_id=$1",
          [attempt.id],
        ),
        undefined,
      );
    }

    const providerExpired = await book(
      "quick",
      clock("20:00", next),
      "provider-expired",
      4900,
    );
    await q("select arena_gateway_prepare($1)", [providerExpired.id]);
    const expAttempt = await journal(
      "booking",
      providerExpired.id,
      4900,
      "fg_EXPIRED01",
    );
    await assert.rejects(
      q("select arena_checkout_attach($1,now(),'upi://pay?test=1',4900)", [
        expAttempt,
      ]),
      { code: "P4101" },
    );
    await assert.rejects(
      q(
        "select arena_checkout_attach($1,now()+interval '12 minutes','upi://pay?test=1',4900)",
        [expAttempt],
      ),
      { code: "P4102" },
    );
    await attachAdjusted(expAttempt, 4900);
    assert.equal(
      (
        await first(
          "select arena_gateway_mark_expired('fg_EXPIRED01') as state",
        )
      ).state,
      "expired",
    );
    assert.equal((await slot("quick", "20:00", next)).state, "available");
    assert.equal(
      (await first("select arena_gateway_mark_expired('fg_PAID0001') as state"))
        .state,
      "verified",
    );
    const actor = "12345678-1234-1234-1234-123456789012";
    await q("insert into auth.users(id) values($1)", [actor]);
    await q("insert into profiles(id,role) values($1,'admin')", [actor]);
    const archive = (id, desired = true) =>
      first("select arena_archive_bookings(array[$1]::uuid[],$2,$3) as count", [
        id,
        desired,
        actor,
      ]);
    await assert.rejects(archive(paid.id), /closed unpaid/);
    assert.equal((await archive(providerExpired.id)).count, 1);
    assert.equal((await archive(providerExpired.id, false)).count, 1);
    assert.equal((await archive(providerExpired.id)).count, 1);
    assert.equal(
      await settle("fg_EXPIRED01", 4900, 4900, "111111111114"),
      "verified",
    );
    assert.equal(
      (
        await first("select archived_at from bookings where id=$1", [
          providerExpired.id,
        ])
      ).archived_at,
      null,
    );

    const delivery = await first(
      "select * from arena_book_with_delivery('quick',$1,'Player','delivery@example.test','+919876543210','','','deliver-hash','DELIVERY',true,4900,true,'','both',true)",
      [clock("21:00", next)],
    );
    const claimDelivery = () =>
      q("select * from arena_claim_ticket_delivery($1,true,true)", [
        delivery.id,
      ]);
    assert.deepEqual((await claimDelivery()).rows, []);
    await q("select arena_gateway_prepare($1)", [delivery.id]);
    await attachAdjusted(
      await journal("booking", delivery.id, 4900, "fg_DELIVERY1"),
      4900,
    );
    assert.equal(
      (
        await first(
          "select arena_claim_checkout_check('fg_DELIVERY1') as claimed",
        )
      ).claimed,
      true,
    );
    assert.equal(
      (
        await first(
          "select arena_claim_checkout_check('fg_DELIVERY1') as claimed",
        )
      ).claimed,
      false,
    );
    assert.equal(
      await settle("fg_DELIVERY1", 4900, 4900, "111111111115"),
      "verified",
    );
    const jobs = (await claimDelivery()).rows;
    assert.deepEqual(jobs.map((row) => row.channel).sort(), [
      "email",
      "whatsapp",
    ]);
    assert.deepEqual((await claimDelivery()).rows, []);
    const scanTimed = async (
      redeem,
      override,
      admin,
      note = "Guest arrived early",
    ) =>
      (
        await first(
          "select arena_ticket_scan('DELIVERY',$1,$2,$3,$4) as result",
          [redeem, override, admin, note],
        )
      ).result;
    assert.equal((await scanTimed(false, null, actor)).reason, "too_early");
    assert.equal(
      (await scanTimed(true, "too_early", actor, " ")).state,
      "outside_window",
    );
    assert.equal(
      (await scanTimed(true, "too_late", actor)).state,
      "outside_window",
    );
    assert.equal(
      (await scanTimed(true, "too_early", null)).state,
      "outside_window",
    );
    assert.equal(
      (await scanTimed(true, "too_early", actor)).state,
      "resource_unavailable",
    );
    await q("delete from resource_reservations where booking_id=$1", [paid.id]);
    assert.equal(
      (await scanTimed(true, "too_early", actor)).state,
      "activated",
    );
    assert.equal((await scanTimed(true, "too_early", actor)).state, "redeemed");
    assert.match(
      (
        await first(
          "select action from audit_logs where target='DELIVERY' and actor=$1",
          [actor],
        )
      ).action,
      /^override ticket window: too_early · Guest arrived early · .* → .* \/ .* → /,
    );
    await q("select arena_live_action($1,'complete',null,null,'')", [
      delivery.id,
    ]);
    await q("delete from resource_reservations where booking_id in ($1,$2)", [
      delivery.id,
      providerExpired.id,
    ]);
    await q(
      "update bookings set starts_at=now()-interval '30 minutes',ends_at=now()-interval '15 minutes' where id=$1",
      [providerExpired.id],
    );
    const lateCode = (
      await first("select code from gaming_tickets where booking_id=$1", [
        providerExpired.id,
      ])
    ).code;
    const lateScan = async (redeem, override) =>
      (
        await first("select arena_ticket_scan($1,$2,$3,$4,$5) as result", [
          lateCode,
          redeem,
          override,
          actor,
          "Guest arrived late",
        ])
      ).result;
    assert.equal((await lateScan(false, null)).reason, "too_late");
    await q(
      "update gaming_tickets set expires_at=now()-interval '1 second' where booking_id=$1",
      [providerExpired.id],
    );
    assert.equal((await lateScan(true, "too_late")).state, "expired");
    await q(
      "update gaming_tickets set expires_at=now()+interval '1 hour' where booking_id=$1",
      [providerExpired.id],
    );
    assert.equal((await lateScan(true, "too_late")).state, "activated");
    const cancel = await book(
      "quick",
      clock("22:00", next),
      "cancel-bulk",
      4900,
    );
    await assert.rejects(
      q("select arena_cancel_unpaid_bookings(array[$1,$2]::uuid[],$3)", [
        cancel.id,
        paid.id,
        actor,
      ]),
      /pending unpaid/,
    );
    assert.equal(
      (await first("select status from bookings where id=$1", [cancel.id]))
        .status,
      "pending",
    );
    assert.equal(
      (
        await first(
          "select arena_cancel_unpaid_bookings(array[$1]::uuid[],$2) as changed",
          [cancel.id, actor],
        )
      ).changed,
      1,
    );
    assert.equal((await slot("quick", "22:00", next)).state, "available");
    const siteBefore = (
      await first("select value from website_settings where id=1")
    ).value;
    await assert.rejects(
      q("select arena_update_contact_phone('invalid')"),
      /Invalid public contact/,
    );
    await q("select arena_update_contact_phone('+919226462473')");
    const siteAfter = (
      await first("select value from website_settings where id=1")
    ).value;
    assert.deepEqual(siteAfter, {
      ...siteBefore,
      settings: { ...siteBefore.settings, contactPhone: "+919226462473" },
    });
    const desk = async (
      reference,
      at,
      method,
      received,
      phone = "+919876543210",
    ) =>
      await first("select * from arena_front_desk_book($1,$2)", [
        {
          reference,
          hash: reference + "-private",
          start: at,
          method,
          received,
          name: "Walk-in",
          phone,
          plan: "quick",
          delivery: "in_person",
        },
        actor,
      ]);
    // The booking's five minutes fit before midnight. The old RPC checks
    // the package's fifteen minutes instead and rejects the same input.
    const shortened = {
      reference: "DESK-SHORT",
      hash: "shortened-private",
      start: clock("23:55", next),
      method: "later",
      name: "Walk-in",
      phone: "+919876543210",
      plan: "quick",
      minutes: 5,
      delivery: "in_person",
    };
    await assert.rejects(
      q("select arena_front_desk_baseline($1,$2)", [shortened, actor]),
      /Booking details or slot unavailable/,
    );
    assert.equal(
      (
        await first("select * from arena_front_desk_book($1,$2)", [
          shortened,
          actor,
        ])
      ).minutes,
      5,
    );

    const complimentary = {
      reference: "DESK-COMP",
      hash: "original-private",
      start: clock("22:47", next),
      method: "complimentary",
      received: 0,
      paymentNote: "Owner approved",
      name: "Walk-in",
      phone: "+919876543210",
      plan: "quick",
      minutes: 5,
      delivery: "in_person",
    };
    await assert.rejects(
      q("select arena_front_desk_baseline($1,$2)", [complimentary, actor]),
      { code: "23514" },
    );
    await assert.rejects(
      q("select arena_front_desk_book($1,$2)", [
        { ...complimentary, method: "cash", received: 0 },
        actor,
      ]),
      { code: "P1405", detail: "payment validation" },
    );
    const comp = await first("select * from arena_front_desk_book($1,$2)", [
      complimentary,
      actor,
    ]);
    assert.equal(comp.total, 0);
    assert.equal(comp.discount, 4900);
    assert.equal(comp.payment, "received");
    assert.equal(comp.email, null);
    assert.equal(
      (await q("select * from payments where booking_id=$1", [comp.id])).rows
        .length,
      0,
    );
    assert.equal(
      (await q("select * from gaming_tickets where booking_id=$1", [comp.id]))
        .rows.length,
      1,
    );
    assert.equal(
      (
        await q("select * from ticket_deliveries where booking_id=$1", [
          comp.id,
        ])
      ).rows.length,
      0,
    );
    await q(
      "select arena_add_ticket_delivery($1,$2,'email','consented@example.test',$3)",
      [comp.id, actor, "a".repeat(64)],
    );
    const alternative = await first(
      "select tracking_hash,delivery_tracking_hash,delivery_preference from bookings where id=$1",
      [comp.id],
    );
    assert.equal(alternative.tracking_hash, complimentary.hash);
    assert.equal(alternative.delivery_tracking_hash, "a".repeat(64));
    assert.equal(alternative.delivery_preference, "email");
    await q("select * from arena_claim_ticket_delivery($1,true,false)", [
      comp.id,
    ]);
    await assert.rejects(
      q(
        "select arena_add_ticket_delivery($1,$2,'email','changed@example.test',$3)",
        [comp.id, actor, "a".repeat(64)],
      ),
      /already been attempted/,
    );
    await q("update bookings set tracking_hash='revoked-private' where id=$1", [
      comp.id,
    ]);
    assert.equal(
      (
        await first("select delivery_tracking_hash from bookings where id=$1", [
          comp.id,
        ])
      ).delivery_tracking_hash,
      null,
    );

    const walkin = await desk("DESK-CASH", clock("22:30", next), "cash", 4900);
    assert.equal(walkin.email, null);
    assert.equal(walkin.payment, "received");
    assert.equal(
      (
        await first("select amount from payments where booking_id=$1", [
          walkin.id,
        ])
      ).amount,
      4900,
    );
    assert.ok(
      await first("select code from gaming_tickets where booking_id=$1", [
        walkin.id,
      ]),
    );
    await q("select arena_reverse_offline_payment($1,$2,'Cash was returned')", [
      walkin.id,
      actor,
    ]);
    assert.equal(
      (
        await first(
          "select sum(amount)::int amount from payments where booking_id=$1",
          [walkin.id],
        )
      ).amount,
      0,
    );

    const mixed = await desk(
      "DESK-MIXED",
      clock("22:30", next),
      "famgateway",
      0,
    );
    await q("select arena_gateway_prepare($1)", [mixed.id]);
    await attachAdjusted(
      await journal("booking", mixed.id, 4900, "fg_DESKMIX1"),
      4900,
    );
    await q(
      "select arena_record_offline_payment($1,$2,'upi',4900,'111111111199','Paid at desk')",
      [mixed.id, actor],
    );
    await assert.rejects(
      q(
        "select arena_record_offline_payment($1,$2,'cash',4900,null,'Duplicate')",
        [mixed.id, actor],
      ),
    );
    assert.equal(
      await settle("fg_DESKMIX1", 4900, 4900, "111111111198"),
      "review",
    );
    assert.equal(
      (
        await first(
          "select count(*)::int amount from payments where booking_id=$1",
          [mixed.id],
        )
      ).amount,
      1,
    );

    const pending = await desk(
      "DESK-CANCEL",
      clock("23:00", next),
      "famgateway",
      0,
    );
    const pending2 = await desk(
      "DESK-CANCEL-2",
      clock("23:30", next),
      "later",
      0,
    );
    await q("select arena_gateway_prepare($1)", [pending.id]);
    await attachAdjusted(
      await journal("booking", pending.id, 4900, "fg_DESKCANC"),
      4900,
    );
    assert.equal(
      (
        await first(
          "select arena_cancel_unpaid_report(array[$1,$2]::uuid[],$3) report",
          [pending.id, pending2.id, actor],
        )
      ).report.count,
      2,
    );
    assert.equal((await slot("quick", "23:00", next)).state, "available");
    assert.equal((await slot("quick", "23:30", next)).state, "available");
    assert.equal(
      await settle("fg_DESKCANC", 4900, 4900, "111111111197"),
      "review",
    );

    await q("select arena_live_action($1,'complete',null,null,'')", [
      providerExpired.id,
    ]);
    await q("delete from resource_reservations where booking_id=$1", [
      providerExpired.id,
    ]);
    await q(
      "update bookings set starts_at='2026-12-21 10:30+05:30',ends_at='2026-12-21 10:45+05:30' where id=$1",
      [mixed.id],
    );
    const fixed = new Date("2026-12-21T05:00:00Z");
    if (Date.now() < fixed.getTime()) {
      await q(
        "update website_settings set value=jsonb_set(jsonb_set(value,'{settings,start}',to_jsonb('2026-12-21'::text)),'{settings,end}',to_jsonb('2026-12-27'::text))",
      );
      const scheduled = await first(
        "select arena_ticket_scan('DESK-MIXED',false,null,$1,null) result",
        [actor],
      );
      assert.equal(scheduled.result.restriction, "outside_dates");
      const activation = await first(
        "select arena_ticket_scan('DESK-MIXED',true,'too_early',$1,'Approved outside festival') result",
        [actor],
      );
      assert.equal(activation.result.state, "activated");
      assert.equal(
        Date.parse(activation.result.session_end) -
          Date.parse(activation.result.checked_in_at),
        900000,
      );
    }
    assert.ok(
      (await first("select arena_infrastructure_health() health")).health
        .database_bytes > 0,
    );
    assert.equal(
      (
        await first(
          "select has_table_privilege('service_role','arena_operations','SELECT') as permitted",
        )
      ).permitted,
      true,
    );
    // Migration 16 protects existing gateway orders and booking history
    // while invalidating the customer checkout and releasing equipment.
    const laterDate = (await first("select ($1::date+3)::text as day", [next]))
      .day;
    await q(
      "update website_settings set value=jsonb_build_object('settings',jsonb_build_object('start',$1::text,'end',$1::text,'open',0,'close',1440))",
      [laterDate],
    );
    const future = (t) => clock(t, laterDate);
    await q(
      "insert into coupons(id,kind,value,max_uses,plan_id) values ('SYNCONCE','fixed',100,1,'quick'),('UNUSED','fixed',100,null,null)",
    );
    await q("select arena_manage_coupon('UNUSED','delete',$1)", [actor]);
    assert.equal(
      await first("select id from coupons where id='UNUSED'"),
      undefined,
    );
    const quote = () =>
      first("select arena_coupon_quote('quick','SYNCONCE') as offer");
    assert.deepEqual((await quote()).offer, (await quote()).offer);
    const stopped = await book(
      "quick",
      future("10:00"),
      "SYNCSTOP",
      4800,
      "SYNCONCE",
    );
    await q("select arena_gateway_prepare($1)", [stopped.id]);
    await attachAdjusted(
      await journal("booking", stopped.id, 4800, "fg_SYNCSTOP"),
      4800,
    );
    await q("select arena_staff_booking_change($1,'cancelled',$2,'unpaid')", [
      stopped.id,
      actor,
    ]);
    assert.equal((await slot("quick", "10:00", laterDate)).state, "available");
    assert.equal(
      (await first("select arena_claim_checkout_check('fg_SYNCSTOP') claimed"))
        .claimed,
      false,
    );
    assert.equal(
      await settle("fg_SYNCSTOP", 4800, 4800, "420976733331"),
      "review",
    );
    assert.equal(
      (await first("select status from bookings where id=$1", [stopped.id]))
        .status,
      "cancelled",
    );
    assert.equal(
      await first("select code from gaming_tickets where booking_id=$1", [
        stopped.id,
      ]),
      undefined,
    );
    assert.equal(
      await first("select id from payments where booking_id=$1", [stopped.id]),
      undefined,
    );
    assert.equal((await quote()).offer.total, 4800);
    await assert.rejects(
      q("select arena_manage_coupon('SYNCONCE','delete',$1)", [actor]),
      { code: "P1601" },
    );
    await q("select arena_manage_coupon('SYNCONCE','archive',$1)", [actor]);
    await assert.rejects(quote(), { code: "22023", detail: "archived" });
    assert.equal(
      (await first("select total from bookings where id=$1", [stopped.id]))
        .total,
      4800,
    );
    await q("select arena_manage_coupon('SYNCONCE','restore',$1)", [actor]);
    await assert.rejects(quote(), { code: "22023", detail: "inactive" });
    await q("select arena_manage_coupon('SYNCONCE','activate',$1)", [actor]);
    assert.equal((await quote()).offer.total, 4800);

    const replaced = await book(
      "quick",
      future("11:00"),
      "SYNCSWAP",
      4800,
      "SYNCONCE",
    );
    await q("select arena_gateway_prepare($1)", [replaced.id]);
    await attachAdjusted(
      await journal("booking", replaced.id, 4800, "fg_SYNCSWAP"),
      4800,
    );
    await q("select arena_supersede_checkout('SYNCSWAP')");
    assert.equal(
      (
        await first("select checkout_replaced from bookings where id=$1", [
          replaced.id,
        ])
      ).checkout_replaced,
      true,
    );
    const fresh = await book("quick", future("11:00"), "SYNCFRESH", 4900);
    assert.equal(fresh.total, 4900);
    assert.equal(
      (
        await first(
          "select amount from gateway_orders where order_id='fg_SYNCSWAP'",
        )
      ).amount,
      4800,
    );
    await assert.rejects(
      q("update bookings set coupon_id=null where id=$1", [replaced.id]),
      { code: "22023" },
    );

    const paidAtDesk = await book("quick", future("13:00"), "SYNCCASH", 4900);
    await q("select arena_gateway_prepare($1)", [paidAtDesk.id]);
    await attachAdjusted(
      await journal("booking", paidAtDesk.id, 4900, "fg_SYNCCASH"),
      4900,
    );
    await q(
      "select arena_record_offline_payment($1,$2,'cash',4900,null,'Paid at desk')",
      [paidAtDesk.id, actor],
    );
    await assert.rejects(
      q("select arena_staff_booking_change($1,'cancelled',$2,'unpaid')", [
        paidAtDesk.id,
        actor,
      ]),
      { code: "P1605" },
    );
    assert.equal(
      await settle("fg_SYNCCASH", 4900, 4900, "420976733332"),
      "review",
    );
    assert.equal(
      (
        await first(
          "select count(*)::int count from payments where booking_id=$1",
          [paidAtDesk.id],
        )
      ).count,
      1,
    );
    assert.equal(
      (
        await first(
          "select count(*)::int count from gaming_tickets where booking_id=$1",
          [paidAtDesk.id],
        )
      ).count,
      1,
    );

    const contactBooking = {
      reference: "CONTACT",
      hash: "contact-key",
      start: future("16:00"),
      method: "cash",
      received: 4900,
      name: "Contact Player",
      plan: "quick",
      delivery: "in_person",
      automated: true,
    };
    const createContact = (details) =>
      first("select * from arena_front_desk_book($1,$2)", [
        { ...contactBooking, ...details },
        actor,
      ]);
    await assert.rejects(createContact({}), { code: "P1606" });
    await assert.rejects(createContact({ email: "bad-address" }), {
      code: "P1607",
    });
    const emailOnly = await createContact({ email: "onsite@example.test" });
    assert.equal(emailOnly.phone, null);
    assert.ok(
      await first("select code from gaming_tickets where booking_id=$1", [
        emailOnly.id,
      ]),
    );
    const whatsapp = await createContact({
      reference: "CONTACTWA",
      hash: "contact-wa",
      start: future("16:30"),
      phone: "+919876543210",
      delivery: "whatsapp",
      deliveryConsent: true,
    });
    assert.equal(
      (
        await first(
          "select channel from ticket_deliveries where booking_id=$1",
          [whatsapp.id],
        )
      ).channel,
      "whatsapp",
    );
    await q("select arena_record_maintenance('success',17,'complete',2)");
    await q(
      "select arena_record_maintenance('failure',32,'delivery retries',null)",
    );
    const evidence = (await first("select arena_monitoring_summary() evidence"))
      .evidence;
    assert.equal(
      evidence.maintenance.find((entry) => entry.outcome === "success")
        .reconciled,
      2,
    );
    assert.equal(
      evidence.maintenance.find((entry) => entry.outcome === "failure").stage,
      "delivery retries",
    );
    assert.ok(evidence.activeReservations > 0);
    assert.ok(evidence.gateway.lastVerified);
    assert.ok(evidence.gateway.lastWebhookVerification);
    assert.equal(
      evidence.checkoutFailures.some((entry) => "provider_order_id" in entry),
      false,
    );
    await db.exec("set role anon");
    await assert.rejects(q("select arena_monitoring_summary()"), {
      code: "42501",
    });
    await assert.rejects(q("select * from arena_maintenance_evidence"), {
      code: "42501",
    });
    await assert.rejects(q("select * from arena_operations"), {
      code: "42501",
    });
    await assert.rejects(
      q("select * from arena_front_desk_slots('quick',$1,15)", [next]),
      { code: "42501" },
    );
    await assert.rejects(q("select * from ticket_deliveries"), {
      code: "42501",
    });
    await assert.rejects(q("select * from gateway_checkout_attempts"), {
      code: "42501",
    });
    await assert.rejects(attach(paidAttempt), { code: "42501" });
    await assert.rejects(q("select code from gaming_tickets"), {
      code: "42501",
    });
    await assert.rejects(
      q("select arena_ticket_lookup($1,true,true,null)", [ticket.code]),
      { code: "42501" },
    );
  } finally {
    await db.close();
  }
});
