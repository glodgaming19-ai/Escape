# Escape Gaming Arena

Next.js App Router and TypeScript power the public site and private dashboard. Route handlers validate requests and use Supabase Auth, Storage, and PostgreSQL. The migration treats the shared display as one resource. PostgreSQL rejects overlapping time ranges, including cross-platform bookings, blocks, and giveaway reservations. Each booking keeps a snapshot of the plan name, price, and duration.

## Windows preview with booking and admin

Run `npm ci` and `npm run dev` in the project folder. With no Supabase settings, development starts a local PostgreSQL database and generates a password in `.escape-local/admin-password.txt`. Open `http://localhost:3000/admin` and use `admin@escape.test` and the generated password. The local database and password are git-ignored. This mode uses an explicitly labeled test checkout and does not initiate money transfers. It is available only in development.

## Set up a hosted Supabase database

1. Use a current Node.js LTS release (22.18 or later). Run `npm ci`.
2. Create a Supabase project. Apply all pending SQL migrations in `supabase/migrations` in filename order in the project's SQL editor or run `supabase init`, `supabase link`, and `supabase db push` from this directory with the Supabase CLI.
3. Copy `.env.example` to `.env.local`. Set the project URL, anon key, service-role key, and local site URL. Keep the service-role key server-side. The public pages render with default content when Supabase is unavailable. Hosted booking and admin routes require Supabase.
4. In Supabase Authentication, disable public signup, set the minimum password length to at least 12, and create the operator account with a strong unique password.
5. Grant the operator access using their Auth user UUID in the SQL editor.

   ```sql
   insert into public.profiles(id,role) values ('AUTH-USER-UUID','admin');
   ```

6. Run `npm run dev`. Open the local app and sign into `/admin`. Use the operator account you created in Supabase.

## Operating the site

- The seeded festival is 21–27 December 2026 in Asia/Kolkata. The example hours are 10:00–22:00 IST. Finalize hours, age eligibility, and policies before launch. The Availability editor accepts opening and closing minutes from midnight IST, fully closed dates, per-date overrides, and a pause switch.
- Bookings reserve the full duration when requested. Use **Bookings** to review or release requests and **Booking Calendar** to reserve maintenance and giveaway time. Rescheduling shares the same database exclusion constraint. Share tracking links privately.
- The offer uploader stores raster images in the Supabase `arena-banners` bucket. Uploaded promotional artwork is public. Use the returned URL in the banner editor. The offer order in the editor determines carousel order.
- Use **Payments** to record payments or refunds collected separately. For UPI checkout, verify the transfer through the booking detail screen. Income uses ledger entries and expenses marked actual. Estimated budget figures do not count as expenses.
- The giveaway defaults to closed. Configure its rules, entry window, prize, and permissions before enabling it. Verify entrants before drawing a winner. Confirm the draw with the prize access interval to reserve the shared display atomically, then publish the approved announcement through the editor.
- Requests are reviewed in **Custom Requests**. Quotes do not create reservations. Use the booking calendar or a manual booking when a request is approved.

## Tests

```sh
npm test
npm run build
```

The automated suite applies the SQL migration to an embedded PostgreSQL instance and verifies IST boundaries, duration-dependent starts, overlapping requests, giveaway conflicts, price snapshots, and public-role permissions. The embedded client serializes queries. Before launch, also submit the same interval through two independent clients against the deployed staging database and require one success and one conflict. Exercise approval, rescheduling, tracking, admin access, payments, live timers, and content edits in that staging environment.

## GitHub and Vercel

Push an approved commit to the GitHub repository, import it into Vercel, select the Next.js preset, and set the environment variables from `.env.example` on the server. Use separate Supabase projects for preview and production, set `SITE_URL` to the corresponding HTTPS origin, and apply the migrations before running staging checks. Review [Vercel plan terms](https://vercel.com/docs/plans/hobby) before launch. The Hobby plan is for personal, non-commercial use. Choose a commercially eligible plan such as Pro for this business.

Confirm permission for commercial use of rented equipment, the games, and the venue before accepting paid bookings. Confirm game availability, age rules, and giveaway arrangements before publishing the corresponding offers. Share residential access details privately with confirmed customers.

The calendar groups reservations by date in daily, weekly, and monthly views and offers a chronological timeline. Some site settings, event metadata, giveaway terms, FAQ, and policies use a validated JSON editor. Availability changes flag existing bookings outside the new rules for review and preserve their reservation. Customer anonymization preserves financial records and requires closing active bookings first.

For an isolated local database, run `supabase init` and `supabase start` before step 3. Use your local Supabase API URL and local keys from the CLI output in `.env.local`. Apply migrations to the local database with `supabase db reset` only in a disposable local project, since it deletes local test data.

Under **Book Now**, **Standard Booking** shows the selected plan, duration, time and total as you move through booking. **Custom Session** sends the selected platform, requested game, session length and add-ons to **Admin → Custom Requests** for a quote. Custom requests do not reserve a slot or charge the customer.

## Enable FamGateway on Vercel

1. Check that FamGateway, the receiving account and its KYC status permit your commercial use. Review the provider’s eligibility and acceptable-use terms, including the restrictions on illicit lotteries. Complete the account connection in the FamGateway dashboard. FamGateway documents that it verifies credits through the linked account’s mail integration. Before enabling the integration, review the mailbox access it requests and connect it only through the provider’s dashboard. [Merchant integrations](https://famgateway.in/integrations.php) · [FamGateway terms](https://famgateway.in/terms.php)
2. In Vercel, set the Supabase variables from `.env.example`, `FAMGATEWAY_API_KEY` to the Merchant Default API Key, `ESCAPE_UPI_ID` to your approved receiving handle, and `SITE_URL` to the deployed HTTPS origin. FamGateway signs webhooks with that same Merchant Default API Key. API and webhook traffic use its documented production host. [API keys](https://famgateway.in/api-keys.php) · [FamGateway developer documentation](https://famgateway.in/docs.txt)
3. Register `https://YOUR-DEPLOYED-HOST/api/famgateway/webhook` in FamGateway’s webhook settings. The site also supplies the same URL when it creates orders. Keep the gateway key in Vercel. The site verifies the raw-body HMAC and checks the order again through the authenticated verification endpoint before marking a payment successful. [Webhook settings](https://famgateway.in/webhooks.php)
4. Deploy from the GitHub branch after applying all pending migrations to the selected Supabase project. Confirm merchant eligibility and production readiness before enabling real payments. Leave `FAMGATEWAY_LIVE_ENABLED=false` until then. After approval, set it to `true` in the intended Vercel environment, redeploy, and run a controlled checkout before inviting customers. The automatic payment tests use mocks.

FamGateway publishes five-minute and ten-minute order windows. Escape checks the reported IST timestamps against the server clock and caps checkout at the earlier of the safe provider deadline and the reservation or session cutoff. Database constraints cover simultaneous bookings and scans. A late payment is accepted only if the original slot can still be acquired. Conflicting payments appear in **Payments** for staff review. Staff can verify the gateway status again and contact the customer for reconciliation. Handle actual refunds through your provider or bank and then record them in the dashboard.

Standard paid bookings require automatic checkout. If live payments are disabled, configuration is incomplete, or order creation fails, checkout returns an error instead of creating an unpaid manual booking. Use **Admin → Bookings → Create a manual booking** for staff-managed reservations. In local preview, the test checkout supports staff verification without a transfer.

Use **Admin → Settings → FamGateway payment status** to see which variables the running deployment detects. **Check Gateway Now** checks the provider's status page and uses an authenticated read of an existing order when available. It creates no payment order. Without an existing order, the check cannot confirm your merchant credentials. After Vercel environment changes, redeploy and run the check on your live site. Use `SITE_URL` as the canonical HTTPS origin even when aliases point to the same deployment.

**Checkout diagnostics** under the same settings shows the latest failure stage, the provider HTTP status when available and the failed validation. Apply `20261201080000_checkout_attempts.sql` before deploying the checkout update. The attempt record stores the provider order ID when available, so an error during validation, QR creation or attachment can release the gaming hold without losing the order. A retry opens a separate order after the hold is released. FamGateway expires unpaid orders at the provider deadline. Admin diagnostics include the accepted IST timestamps, parsed UTC expiration, server time, calculated lifetime and any rejection reason. [FamGateway developer documentation](https://famgateway.in/docs.txt)

Apply `20261201090000_famgateway_ttl_amounts.sql` before deploying the expiry and amount update. FamGateway's concurrency engine can add up to ₹0.99 to the UPI amount. Escape shows the exact UPI amount before payment and records it separately from the invoice amount. Verification must independently match both saved amounts for adjusted orders. Use the UPI amount in **Admin → Payments** when reconciling an actual transfer or refund. [FamGateway Concurrency Engine](https://famgateway.in/blog/why-famgateway-upgraded-to-adaptive-concurrency-engine-2.php)

Use **Check order** for a tracked order without an attached checkout. The maintenance endpoint and signed webhooks also reconcile these orders. A verified payment goes to staff review without automatically confirming a booking or issuing a ticket. If the attempt has no provider ID, or predates the migration, find the order by time in **FamGateway → Transactions** and use its recorded status to reconcile it.

### Tickets and session operations

- Use **Track Booking** to display the QR and download the invoice after a verified booking. In **Barcode Scanner**, scan from an HTTPS browser or enter the booking reference manually. A USB reader can type either the reference or the printed token into the input. Only staff can allow early activation.
- Tickets expire 10 days after issuance by default. A booking made further in advance may need staff to reissue the expired, unredeemed ticket before the scheduled visit. Reissue leaves the booking dates unchanged and invalidates the previous token.
- Use **Availability** to enable overnight in-arena bookings across two open dates. The take-home package uses the rental schedule below. December 21–27 remains the default festival window.
- Staff can create a private payment link for an active session extension. If the session or next reservation changes while payment is in flight, the payment goes to reconciliation. Complimentary time and interruption changes are audited.
- Lucky draw entrants must finish 30 minutes or more of recorded play. Staff can reserve the 24-hour prize and share the resulting private ticket link. The campaign remains closed until the entry window, rules and permissions are configured.

### Scheduling and background alerts

- A visible staff dashboard refreshes every 20 seconds and when you return to the tab. Enable browser alerts and sound from **Notifications**. Session alerts persist in the database and are keyed to the session deadline, so repeated checks do not duplicate them.
- For alerts with the dashboard closed, configure optional `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` server settings, then subscribe the staff browser in **Notifications**. Generate keys using `npx web-push generate-vapid-keys`. Keep the private key in deployment settings.
- Configure a scheduler to call `GET /api/maintenance` every minute with `Authorization: Bearer <CRON_SECRET>`. This advances sessions and orders and sends browser push. An active dashboard handles the same session expiry work without a scheduler. Review the hosting plan’s commercial and cron limits before enabling a scheduler. Use a commercially eligible plan with minute scheduling or an authorized external scheduler. No scheduled job or paid service is configured by this repository. [Vercel Cron usage and pricing](https://vercel.com/docs/cron-jobs/usage-and-pricing)

## Checkout, staff tickets, and delivery

Apply `20261202000000_checkout_experience.sql` after the FamGateway TTL and amounts migration. The new checkout reads local payment status every two seconds for the first 90 seconds, then every five seconds. It also asks FamGateway independently about every five and a half seconds at first, then every ten seconds. The **I already paid** button requests an immediate check within the server-side five-second per-order limit. FamGateway still controls how quickly a bank credit becomes verifiable.

The private ticket page and branded PDF include the same scannable Code 128 ticket. Staff can also use the QR or enter a reference. The scanner requests confirmation and audits an administrator’s early or late override. The booking must remain paid and unused, and the full session must fit current operating hours and display availability. Bookings has **Open**, **Closed**, and **Archived** views. Archiving or restoring requires confirmation. Closed, unpaid records without recorded payment activity can be archived in batches of up to 50.

The ticket and invoice are always available through the private link for confirmed bookings. Automatic delivery uses that link and needs the following server-only settings in Vercel.

- Both channels need a strong, stable `TICKET_DELIVERY_SIGNING_KEY` and the existing HTTPS `SITE_URL`. Generate a key with `openssl rand -hex 32`. Keep it stable while bookings are waiting to be delivered.
- Email needs `RESEND_API_KEY` and `TICKET_EMAIL_FROM`. Verify the sender domain with Resend first.
- WhatsApp needs `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TICKET_TEMPLATE`, and optionally `WHATSAPP_TICKET_LANGUAGE` (default `en`). Approve a WhatsApp Business utility template with one text parameter for the private URL. Select a language supported by that template.
- The webhook and customer verification can dispatch delivery after successful payment. The existing authenticated `/api/maintenance` schedule handles retries. Without a configured channel, customers can download the invoice, copy the ticket link or use the optional WhatsApp share link.

## V2 admin recovery and front desk

Dashboard reads are isolated by dataset. If the checkout experience migration is pending, the dashboard can still show core bookings and packages. The compatibility notice names the migration needed for archive and delivery fields. A successful login followed by a dashboard read failure is logged by operation and a sanitized database error code.

Apply `20261202010000_admin_front_desk.sql` after `20261202000000_checkout_experience.sql`. The front desk migration adds an audited reason for early or late check-ins and bulk cancellation for pending unpaid bookings without payment records. An expired ticket must be reissued through the approved staff workflow. Redeemed, refunded and cancelled tickets retain their protections.

**Website Management → Business contact** updates the shared click-to-call number. The original package artwork and soundtrack are local assets. Music is off on a fresh page, loads after a deliberate playback action, and continues across client navigation. Its volume and effect preferences are saved on the device.

No new deployment variables are required for this release. Existing Supabase, FamGateway and optional ticket delivery settings remain in use.

## V3 front desk operations

Run `20261202020000_front_desk_operations.sql` after the 12 existing migrations, then deploy. No new environment variables are required. Admin bulk cancellation accepts pending unpaid bookings with pending or expired gateway orders. Their reservations are released and provider orders remain on file, so a subsequent payment can be reconciled. Archive a cancelled unpaid booking after its linked order expires. Records with payment activity remain in the payment history.

Use **Bookings → Create a manual booking** for pay-later, complimentary, cash, direct UPI, other offline payments, or a new FamGateway checkout. Use **Record offline payment** to record an actual transfer on an existing booking while its reservation is valid. An existing gateway QR stops being available to the customer, while the provider order remains available for authoritative reconciliation. A second payment goes to review. An offline reversal records a negative ledger entry and cancels the booking. It does not transfer money or remove the original entry.

**System Monitoring → System Health** reads Postgres statistics and storage object metadata through an authenticated endpoint. Quotas, delivery confirmation and scheduler execution history are unavailable to this application. The storage breakdown covers objects with size metadata. PDF and barcode generation do not create files in Supabase Storage.

Automatic email uses the existing Resend credentials and a verified sender. Automatic WhatsApp uses the existing Meta Business credentials and approved utility template. Confirm provider allowances and charges in the respective dashboards before enabling them. The WhatsApp composer opens a manual message; it is not a delivery receipt. The drawer can retry failed email jobs and copy a private link when its original token was derived with the configured signing key. Keep privately shared tracking links secure.

## V3 quality update

Apply [Migration 14](supabase/migrations/20261202030000_front_desk_quality.sql) after the existing 13 migrations. In the Supabase project dashboard, open **SQL Editor → New query**, paste the complete file and select **Run** once. Then deploy the updated `website-preview` commit in Vercel. If Vercel uses a different production branch, promote the verified deployment or merge through your usual release process. Verify the deployment’s Git commit before testing the custom domain. Keep `FAMGATEWAY_LIVE_ENABLED=false` until the merchant and production readiness checks are complete.

Under **Admin → Bookings → Create a manual booking**, select the package, date and requested duration before selecting an available IST start time. The live quote uses the selected duration to check the shared display and operating schedule. A shorter or longer duration keeps the package price unless staff apply a discount or add a charge. Use **Admin → Settings → Customer Notification and Delivery → Latest failures** and the displayed operation ID to investigate booking, image decoding and delivery failures.

### Set up customer email with Resend

1. Create an account in the Resend dashboard. Review the current quota, daily limits, sending-domain limits and charges for your plan. Start by checking whether the free tier covers your expected volume. Your plan and verified sender determine where you can deliver tests. [Resend pricing](https://resend.com/pricing) · [Resend account](https://resend.com/)
2. In **Domains → Add Domain**, enter a dedicated sending subdomain such as `tickets.glodcore.in`, or choose `glodcore.in` if you intend to send directly from it. Choose a region and leave the Resend page open so you can copy the exact DNS values for your domain. [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction)
3. Find your authoritative DNS provider from the domain’s nameservers. If Vercel hosts your DNS, open **Vercel → Domains → glodcore.in → DNS Records**. Add each record Resend supplies, including the SPF and DKIM records it requests. Enter the exact type, name, value and MX priority shown by Resend. If Vercel already appends `glodcore.in` to the Name, enter only the label portion. Leave `escape.glodcore.in` and your existing mail records in place. If another provider controls the nameservers, add the records there. [Vercel DNS records](https://vercel.com/docs/domains/managing-dns-records)
4. Return to Resend and click **Verify DNS Records**. Wait for **Verified**. In **API Keys → Create API Key**, choose **Sending access** scoped to the verified domain if available. Save the key directly as the server-only Vercel variable `RESEND_API_KEY`. [Resend API keys](https://resend.com/docs/dashboard/api-keys/introduction)
5. Set `TICKET_EMAIL_FROM` to a sender on your verified domain, such as `Escape Gaming Arena <bookings@tickets.glodcore.in>`. Keep the sender domain consistent with what you verified.

### Set up WhatsApp Business with Meta

1. Review WhatsApp Business Platform billing and policy before enabling the channel. Pricing depends on the recipient market, message category and applicable service window. Meta can charge for approved template messages, including administrator tests, and a Business Solution Provider can add fees. Check the current rate for India in WhatsApp Manager. Send only to recipients who agreed to receive booking messages. [Meta pricing](https://business.whatsapp.com/products/platform-pricing) · [WhatsApp Business policy](https://business.whatsapp.com/policy)
2. In the Meta developer dashboard, create a Business app, add WhatsApp and connect the business portfolio and WhatsApp Business Account. Use the developer test number and add an authorized test recipient while setting up. For a production sender, register or migrate the intended phone number and complete the business and billing steps requested by Meta. Copy the **Phone number ID** from **WhatsApp → API Setup**. This is the numeric ID for the sender, rather than its dialable phone number. [WhatsApp Cloud API setup](https://developers.facebook.com/docs/whatsapp/cloud-api/get-started)
3. For production, use a Meta system user assigned to the app and the WhatsApp Business Account. Generate a token with the WhatsApp messaging permission and only the management access you need to inspect the assigned sender. Keep the token private and plan to replace it when required. The developer dashboard’s temporary token is for initial testing. [Meta access tokens](https://developers.facebook.com/docs/whatsapp/business-management-api/get-started)
4. In **WhatsApp Manager → Message templates**, create a utility template such as `escape_ticket`. For the English locale, an example body is `Your requested Escape Gaming Arena booking information is available here: {{1}}. Keep this link private.` Use one body text variable for the link and avoid marketing copy or required header and button variables. Submit the template and wait for Meta to approve it. Keep its exact name and approved locale code. [WhatsApp message templates](https://developers.facebook.com/docs/whatsapp/business-management-api/message-templates)

### Add settings in Vercel and test safely

Open the Vercel project and go to **Settings → Environment Variables**. Select the deployment environment you will test. A Git branch deployment normally uses **Preview** and a promoted deployment uses **Production**. Add the names exactly as shown, using the server-only variables. Redeploy after saving. [Vercel environment variables](https://vercel.com/docs/environment-variables)

| Name | Value |
| --- | --- |
| `SITE_URL` | The canonical HTTPS origin. Use `https://escape.glodcore.in` for production. |
| `TICKET_DELIVERY_SIGNING_KEY` | Generate once using `openssl rand -hex 32` in a trusted terminal. Save it in a password manager and keep it stable across deployments. |
| `RESEND_API_KEY` | Resend sending key for the verified domain. |
| `TICKET_EMAIL_FROM` | Verified sender address and optional display name. |
| `WHATSAPP_ACCESS_TOKEN` | Meta access token with WhatsApp messaging permission. |
| `WHATSAPP_PHONE_NUMBER_ID` | Numeric Phone number ID in Meta. |
| `WHATSAPP_TICKET_TEMPLATE` | Exact approved template name. |
| `WHATSAPP_TICKET_LANGUAGE` | Exact approved locale, such as `en` or `en_US`. Defaults to `en`. |

1. Open **Admin → Settings → Customer Notification and Delivery**. Check each configured provider. A sending-only Resend key can restrict the domain-list check. Use the controlled test in the next step to verify that key.
2. Enter an email address or WhatsApp recipient you control, confirm consent and possible charges, and send one test. Check the recipient inbox or chat. A provider acceptance status confirms receipt of the API request. Inbox delivery can be checked in the provider dashboard. The WhatsApp test uses the approved template and a public contact link, with no booking or payment associated with it.
3. Use a test booking and an internal recipient to check invoice and ticket delivery. The booking drawer shows the selected channel, attempt status and provider HTTP code. In-person bookings have no automatic send. You can add a channel to an active paid booking when the recipient consents. Original tracking links remain valid when a delivery link is added. Existing privacy revocation invalidates both links.
4. The authenticated `/api/maintenance` scheduler processes queued jobs and safe retries with the existing `CRON_SECRET`. Check the hosting plan and scheduler before enabling unattended delivery. Email retries stay within Resend’s idempotency window. WhatsApp transport failures with an unknown outcome require staff review. The WhatsApp composer prepares a message for staff to review and send.

## Booking availability and take-home rentals

Apply [Migration 15](supabase/migrations/20261202040000_rental_availability.sql) after Migration 14. In **Supabase → SQL Editor → New query**, paste the complete file and choose **Run** once. Deploy the updated `website-preview` commit in Vercel after SQL succeeds. The deployment uses the existing environment variables. Keep `FAMGATEWAY_LIVE_ENABLED=false` until merchant eligibility and payment readiness are confirmed.

- Use **Admin → Availability** to set the arena dates and hours in IST. Enable **Use separate rental dates and handover hours** to configure the rental pickup dates, pickup hours, and return hours independently. With the box cleared, rentals use the arena date range and default opening and closing times for handovers. For a rental picked up on the last configured day, its return can fall the following day.
- Use **Admin → Packages** to set the booking mode. Migration 15 sets the existing 24-hour PS5 package to **Take-home PS5 rental**. Pre-existing bookings retain the session mode under which they were made. The package’s configured duration determines the rental return time. On the 24-hour package, the scheduled return is exactly 24 hours after pickup.
- In the booking drawer, mark a paid rental ready, confirm the physical handover during the pickup window, and confirm physical return. Handover redeems the pickup ticket once. A console still in customer custody after its scheduled return blocks new PS5 bookings. Existing reservations stay on file so staff can contact affected customers and arrange pickup or rescheduling.
- In **Create a manual booking**, use **Administrator scheduling override** for an exceptional new booking. Enter a reason and confirm the popup. The override changes the schedule check and keeps all resource and future-time checks active. The audit log records the reason.
- Every reservation still has a single row. PostgreSQL enforces time overlap on its equipment set. A PS5 session uses the console and shared display, a PC session uses the PC and shared display, and a rental uses just the console. Existing blocks without a specific booking cover all equipment. The checkout expiry workflow releases unpaid holds as before.

## Checkout synchronization and promo management

Apply [Migration 16](supabase/migrations/20261202050000_checkout_sync_promos.sql) after Migration 15. In **Supabase → SQL Editor → New query**, paste the full file and select **Run** once. Then deploy the updated `website-preview` commit in Vercel. The release uses the existing environment variables.

- The visible checkout and tracking pages check Escape’s local booking status roughly every 2.5 seconds. An active gateway checkout can make a provider fallback check after 12 seconds and then every 15 seconds. The provider checks stop when checkout closes. Admin cancellation releases equipment and invalidates the Escape checkout. A saved QR or UPI link could still be used externally, since FamGateway’s published API has no order cancellation endpoint. Leave signed webhooks and the authenticated `/api/maintenance` scheduler configured so staff can review late payments. [FamGateway API reference](https://famgateway.in/openapi.json)
- **Admin → Promo Codes** shows active usage and historical booking references separately. Staff can permanently delete codes without booking references, or archive a referenced code. Restoring an archived code leaves it inactive until staff activate it. Discounts and booking totals already recorded stay with those bookings.
- **Change Promo Code** on the original checkout closes that unpaid booking and releases the slot before reopening the price review. Submitting again makes a new reservation and a new gateway order. The slot is subject to availability. If a customer already paid using the old QR, staff must reconcile that transfer through the original booking reference.
- Manual bookings require a valid mobile number or email address. Delivery choices still have their own contact requirements. Check the customer consent box to queue automated delivery for a selected channel. In-person bookings can use the private tracking link, invoice and printable ticket with both providers unconfigured. Keep using the [existing Resend and WhatsApp setup instructions](#set-up-customer-email-with-resend).

## Premium storefront, documents and monitoring

Deploy [Migration 17](supabase/migrations/20261202060000_monitoring_evidence.sql) after Migration 16. This migration records the last maintenance success and failure across serverless instances and exposes aggregate, service-role-only health evidence. The booking and payment schema and workflows use the existing migrations. Open **Supabase → SQL Editor → New query**, paste the complete file, and select **Run**. Then deploy the updated `website-preview` commit from Vercel.

No new environment variables are required. Keep the existing `CRON_SECRET` and authenticated maintenance schedule configured if you want run evidence. Deployment version appears when Vercel supplies `VERCEL_GIT_COMMIT_SHA`. System Health reports the last verified webhook payment from the payment ledger, the last maintenance outcomes observed since this migration, and provider acceptance rather than inbox delivery. Database and object quotas remain unavailable without plan data. Storage numbers describe object metadata.

Tracking offers a light **Booking receipt** PDF and a separate **Gaming admission pass**. Print from a PDF viewer. The pass includes an admission Code 128 and an alternative QR, while the paid receipt carries no scannable payment code. Use the original digital pass or a high-resolution print if a photo of the dense barcode has lost detail. A zero-cost booking states **No payment required** and keeps its normal ticket and receipt.

### Customer portal and availability update

Apply `supabase/migrations/20261203000000_customer_portal_availability.sql` once in
the Supabase SQL Editor after the preceding migrations. This adds service-only
verification/session storage, a customer ownership lookup, and a read-only
availability quoting path with the same reservation checks and existing cleanup.
The availability endpoint can use the prior RPCs until the new migration is applied.
The promotional carousel uses the existing website settings row.

For verified access, set `ESCAPE_PORTAL_SECRET` to a dedicated random value such as
the output of `openssl rand -hex 32`. Configure the existing `RESEND_API_KEY` and a
Resend-verified sender in `ESCAPE_PORTAL_EMAIL_FROM` or `TICKET_EMAIL_FROM`.
Keep these server-side. Email codes expire after 10 minutes, are single-use, and
allow up to five attempts before a new code is needed. Verified sessions expire
after 30 minutes. Staff handle delivery and booking-change requests through the
existing support workflow. Mobile OTP is not configured by this release. The
existing private tracking links still work without the new email settings.

The existing Resend settings are used for branded HTML and plain-text mail.
The administrator delivery panel previews sample templates without sending.
See [Email branding and BIMI](docs/email-branding.md) for sender-avatar requirements.
