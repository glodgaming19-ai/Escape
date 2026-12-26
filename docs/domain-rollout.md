# Move Escape Gaming Arena to escapearena.in

Use https://escapearena.in as the primary address. The Instagram profile is https://www.instagram.com/escapearena.in/. The branding change needs no SQL. The accompanying V2.1 application upgrade has a separate database prerequisite.

## Check Supabase before merging

1. Open Supabase → correct project → SQL Editor → New query. Run [the read-only check](domain-preflight.sql). Check migration history as well. Manually run scripts may be absent from CLI history.
2. If every result is true and the migrations are complete, skip both scripts. If any group is partly true, stop and inspect the existing schema. Never rerun partially applied migrations. If all V2 results are false, check prior migrations through 20261203000000 before following the [existing upgrade path](../README.md#upgrade-an-existing-installation).
3. If V2 is installed and all V2.1 results are false, follow [the operations guide](rental-operations.md). Confirm a restorable backup in Database → Backups or take a secure export. Copy Storage objects separately. Rehearse on staging and check duplicate references there and again on production. Apply only the pending [operations migration](../supabase/migrations/20261226000000_rental_operations.sql) once in SQL Editor using BEGIN and COMMIT around the entire script. Check the results again. Keep production records and allocations intact.
4. Existing admins can keep their credentials. For owner tools, check Authentication → Users for your verified account and use its UUID in the owner step of the operations guide. Skip this if already an owner. Keep public signup disabled. For password recovery configure Authentication → Emails → Reset Password with the code placeholder `{{ .Token }}`. Verify other apps sharing the template first.

## Configure the existing Vercel project

1. Open the Escape project → Settings → Domains. Add escapearena.in as a production domain. Add www.escapearena.in as a redirect to https://escapearena.in. In your registrar or active DNS host, use the exact record types, names and targets shown by Vercel. Replace only conflicting records for the same web host. Keep mail, DKIM, SPF, DMARC and verification records. Add a verification TXT only if requested. Wait for valid configuration and HTTPS.
2. In Settings → Environment Variables verify these Production variables. Use Supabase project Settings → API Keys and Connect for the project URL. Keep all credentials in the hosting dashboard. No NEXT_PUBLIC_ prefix is required.

| Name | Value |
| --- | --- |
| SITE_URL | https://escapearena.in without a trailing slash |
| SUPABASE_URL | Existing Supabase project URL |
| SUPABASE_ANON_KEY | Project publishable key or existing anon key |
| SUPABASE_SERVICE_ROLE_KEY | Project secret key or existing service_role key, server only |
| RESEND_API_KEY | Optional existing Resend sending key |
| TICKET_EMAIL_FROM | Optional existing verified sender |

3. Keep Preview variables separate. Use an isolated staging project and matching preview SITE_URL. Do not enter production database keys in Preview. Do not enable FamGateway. A sender domain change is optional. If desired, add a sending subdomain in Resend → Domains, publish the DNS records Resend gives you and wait for verification before changing TICKET_EMAIL_FROM. Supabase Auth uses its own email settings.
4. After HTTPS works, open Supabase → Authentication → URL Configuration. For a dedicated Escape project set Site URL to https://escapearena.in. For a shared project review the other applications first. The staff code flow requires no wildcard redirect. Preserve existing required redirect URLs.
5. Review GitHub checks and staging before merging into website-preview. Confirm the Vercel production branch under project Settings → Environments → Production. Use a deployment built after setting the variables. Check the homepage, Instagram link, /rent, /track, /admin/login, /robots.txt and /sitemap.xml. Check the new URL appears in product data. In Website Management change Instagram to escapearena.in only if a previous custom override remains. No @ goes in that field.
6. Keep old links working. Only redirect dedicated old Escape hosts after testing private tracking links, query strings and integrations. Never redirect a shared host wholesale. Keep the previous deployment and prior environment values for rollback. If necessary pause orders and restore the previous application without undoing database changes.
