# Staff password recovery

Use Supabase Authentication → URL Configuration. Keep the Site URL at
`https://www.glodcore.in` and allow the exact redirect
`https://www.glodcore.in/admin/login`. The website supplies this destination
when staff request a reset. No new environment variables are required.

In Authentication → Emails → Templates → Reset password, the default
`{{ .ConfirmationURL }}` link works with the site's implicit flow. For a
project shared with other apps, keep that link. For Escape alone, the
following template avoids consuming the one-time credential when a mail
scanner opens the link. The code is an alternative for the original tab.
Use either method once. Disable mail-provider click tracking on auth links.

```html
<h2>Reset your Escape staff password</h2>
<p><a href="https://www.glodcore.in/admin/login#type=recovery&amp;token_hash={{ .TokenHash }}">Set a new password</a></p>
<p>Or enter this one-time code on the original reset screen: <strong>{{ .Token }}</strong></p>
<p>If you did not request this, ignore this email. Never share your link or code.</p>
```

Open /admin/login, choose Forgot password, enter the existing staff address
and send one email. Open the newest link in a signed-out browser. Use a
new unique password of 12–128 characters. Sign in again with the same
account and any enrolled authenticator. If a link expires or the page is
refreshed after its credentials have been cleared, request a new email.
After repeated attempts wait ten minutes before starting again.

The reset does not grant staff permissions, change roles or disable MFA.
The application requests global sign-out on success. Already-issued access
tokens may remain valid until expiration. Never send email links, codes,
passwords or screenshots with credentials to support.
