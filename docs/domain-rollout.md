# Release V2.1 on the existing Glodcore site

Keep https://www.glodcore.in and the current DNS configuration. The Instagram profile is https://www.instagram.com/escapearena.in/. The public catalogue runs on V2. Leave RENTAL_BOOKINGS_ENABLED unset or false, along with both payment flags. Public requests to create orders or start the calendar must return 503. Tracking and staff sign-in stay available. Use the public domain checks after publishing. To roll back, restore the previously healthy deployment in Vercel → Deployments and verify public pages and staff access again. Do not roll back the database.

The two V2.1 scripts are held in docs/pending-sql outside Supabase automatic discovery. Only run them after a verified private backup, restore and explicit database approval. Follow [the release checklist](rental-payment-release.md) for both migrations. Only after separate booking approval and operations checks should RENTAL_BOOKINGS_ENABLED be set to true in production.

## Check Supabase before enabling operations

1. Open Supabase → correct project → SQL Editor → New query. Run [the read-only check](domain-preflight.sql). Check migration history as well. Manually run scripts may be absent from CLI history.
2. If every result is true and the migrations are complete, skip both scripts. If any group is partly true, stop and inspect the existing schema. Never rerun partially applied migrations. If all V2 results are false, check prior migrations through 20261203000000 before following the [existing upgrade path](../README.md#upgrade-an-existing-installation).
3. If V2 is installed and all V2.1 results are false, follow [the operations guide](rental-operations.md). Confirm a restorable backup in Database → Backups or take a secure export. Copy Storage objects separately. Rehearse on staging and check duplicate references there and again on production. Apply only the pending [operations migration](pending-sql/20261226000000_rental_operations.sql) once in SQL Editor using BEGIN and COMMIT around the entire script. Check the results again. Keep production records and allocations intact.
4. Existing admins can keep their credentials. For owner tools, check Authentication → Users for your verified account and use its UUID in the owner step of the operations guide. Skip this if already an owner. Keep public signup disabled. For password recovery configure Authentication → Emails → Reset Password with the code placeholder `{{ .Token }}`. Verify other apps sharing the template first.

## Configure the existing Vercel project

1. Keep the existing production domains, email sender and Supabase Auth URL settings. No DNS or Cloudflare change is required.
2. In Settings → Environment Variables verify these Production variables. Use Supabase project Settings → API Keys and Connect for the project URL. Keep all credentials in the hosting dashboard. No NEXT_PUBLIC_ prefix is required.

| Name | Value |
| --- | --- |
| SITE_URL | https://www.glodcore.in without a trailing slash |
| SUPABASE_URL | Existing Supabase project URL |
| SUPABASE_ANON_KEY | Project publishable key or existing anon key |
| SUPABASE_SERVICE_ROLE_KEY | Project secret key or existing service_role key, server only |
| RESEND_API_KEY | Optional existing Resend sending key |
| TICKET_EMAIL_FROM | Optional existing verified sender |

3. Keep Preview variables separate. Use an isolated staging project and matching preview SITE_URL. Do not enter production database keys in Preview. Keep live FamGateway payments disabled.
4. Confirm the existing production HTTPS address opens. Avoid entering any private order or account data into an unverified preview.
5. Review GitHub checks and staging before merging into website-preview. Confirm the Vercel production branch under project Settings → Environments → Production. Use a deployment built after setting the variables. Check the homepage, Instagram link, /rent, /track, /admin/login, /robots.txt and /sitemap.xml. Check the existing Glodcore URL appears in product data. In Website Management change Instagram to escapearena.in only if a previous custom override remains. No @ goes in that field.
6. Keep the previous deployment and prior environment values for rollback. If necessary pause orders and restore the previous application without undoing database changes.
