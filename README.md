# Escape Gaming Arena V2.1

[Glodcore release and Supabase checks](docs/domain-rollout.md)

Doorstep console rentals in Pune on Next.js, Supabase and Vercel. Prices and financial records use integer paise. All rental dates use Asia/Kolkata. Live payment processing is disabled. No gateway keys are needed.

## Run locally

Use Node 22.18 or newer. Run `npm ci`, `npm test`, `npm run build` and `npm run dev`. Open http://127.0.0.1:3000. Without Supabase variables the development server runs PostgreSQL through PGlite. Set `ESCAPE_DEV_PASSWORD` in your development shell to a unique value of at least 12 characters to enable the local identity defined in `lib/local-data.ts`. The previous local password file is ignored. See [V2.1 rollout](docs/rental-operations.md) for staff setup and recovery. Local files are git-ignored. Development never sends email.

## Upgrade an existing installation

1. Take a Supabase database backup and separately back up Storage objects. Confirm the restore procedure on a staging project. Keep the current Vercel deployment available for rollback. Verify commercial hosting eligibility before opening paid operations.
2. Review unfulfilled historical bookings, deliveries and payment obligations. Keep the old tables for reconciliation. Cover any outstanding commitments with inventory blocks in V2. V2 does not convert café tickets into rental agreements.
3. On an existing database with all migrations through `20261203000000_customer_portal_availability.sql`, apply [the rental migration](supabase/migrations/20261225000000_rental_control.sql) once in Supabase SQL Editor, or apply pending migrations in timestamp order with the Supabase CLI. New databases need the entire migration chain. The migration leaves old records intact. It uses the existing btree_gist extension and creates RLS-protected tables, service-role functions, a private evidence bucket and a public artwork bucket.
4. Retain the existing server-only environment variables listed in .env.example. Keep public signups disabled. Staff accounts must have a Supabase Auth user and an administrator row in public.profiles. Verify the account UUID before granting the admin role. Never put service keys in client code. Use a separate staging database for development and preview orders.
5. Deploy the tested commit through the GitHub branch linked to the Vercel production project. Verify /, /rent, /track, /admin and /contact. Inspect runtime logs for rental database read errors, transaction failures or delivery warnings. Without the migration the catalogue uses launch defaults, rental ordering is locked, and enquiries are saved to the existing protected inbox for import. If a rollback is needed, pause requests first and reconcile new orders and holds before changing deployments. Never drop V2 tables to roll back the application.

## Open reservations

- In **Suppliers**, record the actual agreement, start and end dates, return deadline, liability and confirmed onward rental rights. The weekly ₹4,200 estimate is for planning. Mark supplier cost paid only when verified. Do not add the same expense twice.
- In **Inventory**, create a separate stable ID for each unit. Assign its supplier, authorisation and state. Leave supplier empty only for owned equipment. The default kit needs one each of PS5, CONTROLLER and GAME. Check licensing for each game. The extra controller requires another available unit. Review cost before activating it.
- In **Products**, **Rental Plans** and **Add-ons**, check each kit, image, game, day rate, deposit and included equipment. In **Service Areas**, add each PIN and locality pair with its distance. Check handover and collection times, allowed dates, turnaround, payment instructions and deposit timeline in **Settings**. A zero radius uses the service area list alone. The default rental dates are conservative planning limits separate from the order acceptance window. Extend customer returns only after verifying supplier windows.
- Review the six **Rental Policies** with the adult owner. Editing policy text, deposit conditions or refund timeline resets policy approval. Confirm the approved terms in **Settings**, enable delivery, then lift the pause. The emergency stop closes new orders without cancelling existing rentals. The named game banner stays off until the rights flag and publishing switch are both enabled.
- **Orders** begin unpaid with a time-limited equipment hold. Staff check contact details independently before approval. Confirm a verified email only after checking the address. Payment and deposit entries require independent verification and a unique reference. Late or changed handovers require a new agreement on timing and rescheduling. Inspect the kit before dispatch, verify the private pass and equipment at handover, and perform a separate return inspection. Resolve deposit balances before closing.
- **Notifications** and **Live Operations** refresh while open. The private tracking page includes receipts, support replies and status updates. With a verified sender and production Resend configuration, email-verified renters receive operational updates. The invoice button sends a PDF on staff request. Provider acceptance does not guarantee delivery. Monitor logs and follow up on failures. No live payment webhooks or unattended external reminder jobs are enabled.

## Data model and verification

Order documents hold item and price snapshots, customer and delivery details, terms accepted, inspections, history and verified payment entries. Private tracking keys are hashed. A versioned transaction protects quote use, inventory, schedules and edit races. PostgreSQL independently excludes overlapping physical unit assignments. Expired requests release their holds on the next availability or order operation. The operational history keeps the last 500 entries in the UI. The database retains the complete log.

This design reads the current rental records together on operational requests for a small inventory. Public website content uses a separate configuration-only read. Before scaling, benchmark record volumes, partition historical data and add paginated queries. Verify provider backup retention and alerts in Supabase and Vercel.

The regression suite covers historical database compatibility plus V2 pricing, permission and area gates, offer limits, holds, extension conflicts, private access, verified payments, deposit accounting, inspection, stale transactions and database exclusion constraints. On staging, test two independent customers requesting the same time and ensure exactly one succeeds. Check the other customer cannot retrieve the order, PDF or evidence. Verify email and Storage configuration with controlled staging accounts before relying on external services.
