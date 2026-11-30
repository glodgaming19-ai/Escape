# Escape Gaming Arena

Next.js App Router and TypeScript power the public site and private dashboard. Route handlers validate requests and use Supabase Auth, Storage, and PostgreSQL. The migration treats the shared display as one resource. PostgreSQL rejects overlapping time ranges, including cross-platform bookings, blocks, and giveaway reservations. Each booking keeps a snapshot of the plan name, price, and duration.

## Local setup

1. Use Node.js 22 or later. Run `npm ci`.
2. Create a Supabase project. Apply `supabase/migrations/20261201000000_arena.sql` in the project's SQL editor or run `supabase init`, `supabase link`, and `supabase db push` from this directory with the Supabase CLI.
3. Copy `.env.example` to `.env.local`. Set the project URL, anon key, service-role key, and local site URL. Keep the service-role key server-side. The public pages render with default content when Supabase is unavailable. Forms require Supabase.
4. In Supabase Authentication, disable public signup, set the minimum password length to at least 12, and create the operator account with a strong unique password.
5. Grant the operator access using their Auth user UUID in the SQL editor.

   ```sql
   insert into public.profiles(id,role) values ('AUTH-USER-UUID','admin');
   ```

6. Run `npm run dev`. Open the local app and sign into `/admin`. Onboarding does not generate an administrator password.

## Operating the site

- The seeded festival is 21–27 December 2026 in Asia/Kolkata. The example hours are 10:00–22:00 IST. Finalize hours, age eligibility, and policies before launch. The Availability editor accepts opening and closing minutes from midnight IST, fully closed dates, per-date overrides, and a pause switch.
- Bookings reserve the full duration when requested. Use **Bookings** to review or release requests and **Booking Calendar** to reserve maintenance and giveaway time. Rescheduling shares the same database exclusion constraint. Share tracking links privately.
- The offer uploader stores raster images in the Supabase `arena-banners` bucket. Uploaded promotional artwork is public. Use the returned URL in the banner editor. The offer order in the editor determines carousel order.
- Use **Payments** to record payments or refunds collected separately. The app has no payment gateway. Income uses ledger entries and expenses marked actual. Estimated budget figures do not count as expenses.
- The giveaway defaults to closed. Configure its rules, entry window, prize, and permissions before enabling it. Verify entrants before drawing a winner. Confirm the draw with the prize access interval to reserve the shared display atomically, then publish the approved announcement through the editor.
- Requests are reviewed in **Custom Requests**. Quotes do not create reservations. Use the booking calendar or a manual booking when a request is approved.

## Tests

```sh
npm test
npm run build
```

The automated suite applies the SQL migration to an embedded PostgreSQL instance and verifies IST boundaries, duration-dependent starts, overlapping requests, giveaway conflicts, price snapshots, and public-role permissions. The embedded client serializes queries. Before launch, also submit the same interval through two independent clients against the deployed staging database and require one success and one conflict. Exercise approval, rescheduling, tracking, admin access, payments, live timers, and content edits in that staging environment.

## GitHub and Vercel

Push an approved commit to the GitHub repository, import it into Vercel, select the Next.js preset, and set the environment variables from `.env.example` on the server. Use separate Supabase projects for preview and production, set `SITE_URL` to the corresponding HTTPS origin, and apply the migration before running staging checks. Review [Vercel plan terms](https://vercel.com/docs/plans/hobby) before launch. The Hobby plan is for personal, non-commercial use. Choose a commercially eligible plan such as Pro for this business.

Confirm permission for commercial use of rented equipment, the games, and the venue before accepting paid bookings. Confirm game availability, age rules, and giveaway arrangements before publishing the corresponding offers. Share residential access details privately with confirmed customers.

The calendar groups reservations by date in daily, weekly, and monthly views and offers a chronological timeline. Some site settings, event metadata, giveaway terms, FAQ, and policies use a validated JSON editor. Availability changes flag existing bookings outside the new rules for review and preserve their reservation. Customer anonymization preserves financial records and requires closing active bookings first.

For an isolated local database, run `supabase init` and `supabase start` before step 3. Use your local Supabase API URL and local keys from the CLI output in `.env.local`. Apply migrations to the local database with `supabase db reset` only in a disposable local project, since it deletes local test data.
