# Escape transactional email and sender logo

The verification flow, booking ticket queue, and administrator-requested test
now use Escape templates with both HTML and plain text. An eligible booking
uses its existing single delivery job for confirmation and document links.
No new sends are scheduled for changes, cancellations, refunds, or reminders.
The document-only design can be inspected in the authenticated preview.
The booking, ticket, and receipt buttons open actions on the existing private
tracking page. The verification email links to the public tracking form.

## Gmail sender logo for tickets.escapearena.in

The original Escape logo inside the message is live when an email client loads
images from the website. A logo next to the sender is controlled by the
receiving mailbox provider through BIMI. Resend sender verification alone does
not turn it on.

### What BIMI needs

1. Obtain a vector master approved by Escape. Export a square, centered
   **SVG Tiny Portable/Secure (Tiny PS)** file. Use paths or shapes, an opaque
   solid background and an accessible title. Avoid scripts, animation,
   external references, raster embeds and unconverted text. The supplied
   Escape logo files are raster images. A Tiny PS version has not been
   prepared or published because a vector master has not been supplied.
2. Inventory every legitimate sender for the sending subdomain and parent
   domain. Inspect aggregate DMARC reports and verify alignment between the
   From domain and passing SPF or DKIM for all streams. Gmail BIMI requires
   an enforcing DMARC policy of quarantine or reject at 100 percent. A
   policy on the organizational domain may also affect its subdomains.
3. Choose a Mark Certificate recognized by Gmail. A VMC generally requires an
   accepted trademark and can show Gmail’s verified checkmark. A CMC may
   be available for an eligible unregistered logo and can display it without
   the VMC checkmark. Certificate and trademark costs vary. A certificate
   typically has an ongoing issuance or renewal cost. Request current prices
   from the issuer before making any purchase.
4. After the DMARC impact has been reviewed, host the validated logo and
   certificate chain over HTTPS. The default selector TXT record for messages
   whose From address uses this subdomain is
   `default._bimi.tickets.escapearena.in`. A typical value is
   `v=BIMI1; l=https://<approved-host>/escape-bimi.svg; a=https://<approved-host>/escape-mark.pem`.
   Use the issuer’s actual public chain. Send an authorized test and check
   authentication results and the sender image in the receiving Gmail mailbox.
   Provider support, reputation checks and display criteria vary.

This workspace could not verify the domain’s public TXT records through its
resolver. DMARC enforcement, a published BIMI record, and the Gmail sender avatar
therefore remain unverified. No DNS, sending-domain, certificate or secret
changes are required for the in-message brand templates.

- [Google Workspace Gmail BIMI requirements](https://support.google.com/a/answer/10911320)
- [BIMI Group implementation guide](https://bimigroup.org/implementation-guide/)
- [BIMI Group SVG logo guidance](https://bimigroup.org/creating-bimi-svg-logo-files/)
