# Rental V2.1 rollout

## Protect the existing business

1. In Supabase, confirm a restorable database backup or export a database snapshot. Back up private inspection evidence and public artwork separately. Restore into an isolated staging project and verify the record counts and the private bucket. Retain the current Vercel deployment ID and record active orders, unpaid balances and assigned equipment.
2. On the restored project, check migration history through `20261225000000_rental_control.sql`. Confirm that the following query returns zero rows. Investigate duplicate receipts against the ledger before applying the unique index.

   ```sql
   select lower(trim(p->>'reference')) as reference, count(*)
   from public.rental_records
   cross join lateral jsonb_array_elements(detail->'payments') p
   where kind='orders'
   group by 1 having count(*) > 1;
   ```
3. In Supabase SQL Editor, run the entire [operations migration](../supabase/migrations/20261226000000_rental_operations.sql) once within a transaction. It requires the V2 rental tables. The new tables use RLS with browser access revoked. Server functions perform privileged operations. Keep the service key server-only. Preview environments need their own staging database, site URL and isolated email configuration.
4. Keep public signup disabled. In Authentication → Users, confirm the intended owner's email and copy that user's UUID. In the SQL Editor replace the placeholder with that UUID and check the returned row.

   ```sql
   insert into public.rental_staff(id,role)
   select id, 'owner' from auth.users
   where id = 'REPLACE-WITH-VERIFIED-UUID'::uuid and email_confirmed_at is not null
   on conflict(id) do update set role='owner'
   returning id,role;
   ```

5. Open `/admin/login` with the owner's Supabase email and password. Existing profiles with admin access keep that role unless overridden. Owners can assign existing confirmed Supabase identities from Owner → Team access. Admins manage operations. Delivery, support and finance get restricted read-only queues. Marking a user revoked overrides the old profile on subsequent requests. Owners are managed through SQL only. Recheck legacy profile permissions before rolling back to a version without rental staff roles.
6. To enable code recovery, configure the Supabase Auth **Reset Password** email template to include the recovery code placeholder `{{ .Token }}`. Check other applications sharing this template before replacing existing links. Test with a staging mailbox. The login form accepts a six-digit authenticator code for users already enrolled in Supabase TOTP. Enrolment is external. Local development uses the shell variable described in the README.
7. Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:browser` and `npm run build`. Point `CHROME_BIN` at a local Chrome or Chromium executable for the browser check. Use a fresh working tree without a running development server. The browser test uses temporary local data. Run the GitHub workflow on the proposed change, require its verify job via branch rules and use Vercel's Git preview with staging credentials. Set Vercel deployment checks or a controlled promotion gate before enabling automatic production releases.
8. Test staff login, a rental including add-ons, duplicate submission, receipt and private tracking. Verify 401 for signed-out admin calls, 403 for restricted staff and revoked access after a role change. Confirm service areas, campaign and supplier windows and payment readiness. Repeat backup and migration checks for production before promotion. Verify the home page, /rent, /track, /admin/login, /api/rentals calendar and private document access after rollout. If checks fail, stop new orders from Overview, restore the prior application deployment and reconcile incoming orders and holds. Preserve the database, uploaded evidence and ledger.

## Availability

The default acceptance window is 28 December 2026 through 5 January 2027 inclusive in IST. The equipment window runs from 30 December 2026 to 6 January 2027. Existing saved settings must be reviewed separately. Only extend it to dates actually covered by your inventory and supplier agreements. Each rental day is exactly 24 hours. A seven-day handover at noon on 30 December requires noon in both schedules, a return at noon on 6 January and supplier coverage through the inspection buffer. The default times are 10:00, 12:00, 14:00 and 18:00.

Open Overview → Availability diagnostics. Select the product and duration. Check the campaign gate separately from the available slots. Inventory needs one authorised Ready unit for each kit kind, including the game and controller. A second controller needs another eligible unit, approved cost and enabled add-on. Verify blocks and overdue orders, supplier authorisation, dates and deadline, active delivery areas, policy approval, delivery and pause settings. Inventory holds expire during authoritative reads. PostgreSQL serialises updates by revision and excludes overlapping unit intervals. Waitlist requests appear only for an open window with feasible dates and no complete kit. Staff use Contact customer to notify the renter, create an order with the customer’s consent and link a verified matching order.

## Monitoring and limits

Owner → System health shows up to 500 measurements from the current runtime instance. Percentiles use milliseconds except CLS. Browser readings come from the public site. They are untrusted diagnostics. Cold starts reset samples. Logs include request ID, timestamp, operation, status and elapsed time. Review Vercel logs for rejected requests. Rate limits use Supabase counters. Review Vercel Firewall and deployment protection in the hosting dashboard before release. The app uses Vercel request distribution and a short per-instance catalogue cache. Other instances may serve previous public content for up to 15 seconds. Checkout and payments recheck database state. No managed cache subscription is required.

Online payment processing is disabled. Only during an authorised owner-enabled fallback use independent manual confirmation with a unique reference. Confirm merchant eligibility, the current provider specification, settled amounts, retry and signed event handling in a sandbox before connecting a rental gateway. The historical café gateway tests cover the old contract only.

Run `node tests/rental-health.mjs https://your-staging-host.example` against the canonical preview origin and repeat against the production origin after promotion. This read-only check expects public storefront routes and a signed-out staff redirect. For access-controlled previews use a runner with approved preview access. Keep deployment protection enabled. The check does not exercise inventory, authentication or payment writes.

## Release verification

After the V2.1 migration run [the read-only access check](verify-rental-access.sql) in Supabase SQL Editor. All five columns should be true. If any fail, pause promotion and inspect grants, RLS, the receipt trigger and allocation exclusion constraint. Do not grant browser roles direct table access. Verify the original order, payment and equipment counts before reopening. The current site remains on https://www.glodcore.in and Instagram uses @escapearena.in.

To reconcile a pending refund, select the original request reference in the order ledger. Record the new, independently verified transaction reference and the actual amount returned. Partial settlements reduce the selected request's remaining amount. Pending requests reserve funds and block fulfilment. Review older unresolved entries before dispatch. These ledger actions record manual transactions only. They never send money.

## Automatic rental payment prerequisite

Follow [the payment release checklist](rental-payment-release.md) before accepting any paid bookings. The gateway migration follows the operations migration. The two switches default to off. The previous V2 preflight alone is insufficient.
