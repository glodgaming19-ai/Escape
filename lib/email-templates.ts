import { productionSite } from "./site";
import { ist, money } from "./content";
import { paymentStatus } from "./payment-display";
import type { PaymentEvidence } from "./booking-finance";

type Action = { label: string; href: string };
type Message = {
  origin: string;
  subject: string;
  label: string;
  heading: string;
  paragraphs: string[];
  rows?: [string, string][];
  code?: string;
  actions: Action[];
  privacy: string;
};
const brand = "Escape Gaming Arena";
const fallback = productionSite;
const encode = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char]!,
  );

export function emailOrigin(value?: string) {
  try {
    const url = new URL(value ?? "");
    if (url.protocol === "https:" && !url.username && !url.password)
      return url.origin;
  } catch {}
  return fallback;
}

function render({
  origin,
  subject,
  label,
  heading,
  paragraphs,
  rows,
  code,
  actions,
  privacy,
}: Message) {
  const safeOrigin = emailOrigin(origin);
  const site = encode(safeOrigin);
  const link = (action: Action, primary: boolean) => {
    const href = new URL(action.href, safeOrigin);
    if (href.origin !== safeOrigin || href.protocol !== "https:")
      throw new Error("Invalid email action");
    return `<tr><td style="padding:0 0 9px;"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td bgcolor="${primary ? "#4338ca" : "#edf0ff"}" style="border-radius:7px;mso-padding-alt:12px 17px;"><a href="${encode(href.href)}" style="display:inline-block;padding:12px 17px;color:${primary ? "#ffffff" : "#282777"};font-size:14px;font-weight:700;text-decoration:none;">${encode(action.label)}</a></td></tr></table></td></tr>`;
  };
  const details = rows
    ?.map(
      ([name, value]) =>
        `<tr><th scope="row" align="left" valign="top" style="padding:9px 8px 9px 12px;color:#4b5674;font-size:13px;font-weight:600;border-bottom:1px solid #e1e6f2;">${encode(name)}</th><td valign="top" style="padding:9px 12px 9px 4px;color:#151d35;font-size:14px;font-weight:700;border-bottom:1px solid #e1e6f2;">${encode(value)}</td></tr>`,
    )
    .join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light"><title>${encode(subject)}</title></head>
<body style="margin:0;padding:0;background:#edf0f8;color:#17213a;font-family:Arial,Helvetica,sans-serif;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#edf0f8"><tr><td align="center" style="padding:20px 10px;">
<!--[if mso]><table role="presentation" width="600"><tr><td><![endif]-->
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:600px;border:1px solid #dce2ef;border-collapse:separate;border-radius:14px;overflow:hidden;">
<tr><td bgcolor="#141933" style="padding:14px 24px;border-bottom:4px solid #7765f4;"><table role="presentation" cellspacing="0" cellpadding="0"><tr><td valign="middle" style="padding-right:14px;"><img src="${site}/escape-ticket-logo.png" alt="Escape Gaming Arena logo" width="65" height="54" style="display:block;border:0;color:#ffffff;font-size:11px;"></td><td valign="middle" style="color:#ffffff;font-size:18px;font-weight:700;">Escape Gaming Arena</td></tr></table></td></tr>
<tr><td bgcolor="#ffffff" style="padding:24px;color:#17213a;">
<p style="margin:0 0 8px;color:#4338ca;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;">${encode(label)}</p>
<h1 style="margin:0 0 18px;color:#151b36;font-size:27px;line-height:1.2;">${encode(heading)}</h1>
${code ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin-bottom:18px;"><tr><td align="center" bgcolor="#eef0ff" style="padding:19px;border:1px solid #d2d6fa;border-radius:9px;color:#232470;font-family:Courier New,monospace;font-weight:bold;font-size:32px;letter-spacing:4px;">${encode(code.slice(0, 3) + " " + code.slice(3))}</td></tr></table>` : ""}
${paragraphs.map((line) => `<p style="margin:0 0 14px;color:#36415c;font-size:15px;line-height:1.55;">${encode(line)}</p>`).join("")}
${details ? `<table aria-label="Booking information" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f4f6fc" style="margin:4px 0 18px;border:1px solid #e1e6f2;border-radius:8px;">${details}</table>` : ""}
<table role="presentation" cellspacing="0" cellpadding="0">${actions.map((action, index) => link(action, index === 0)).join("")}</table>
<p style="margin:14px 0 0;color:#46516c;font-size:13px;line-height:1.5;">${encode(privacy)}</p>
</td></tr>
<tr><td bgcolor="#f4f6fc" style="padding:17px 24px;color:#46516c;font-size:13px;line-height:1.5;border-top:1px solid #e1e6f2;"><strong style="color:#222948;">Escape Gaming Arena · Pune, India</strong><br><a href="${site}/contact" style="color:#3d3a9e;">Contact support</a> &nbsp;·&nbsp; <a href="${site}" style="color:#3d3a9e;">Visit Escape</a> &nbsp;·&nbsp; <a href="${site}/policies" style="color:#3d3a9e;">Booking policies</a></td></tr>
</table><!--[if mso]></td></tr></table><![endif]--></td></tr></table></body></html>`;
  const text = [
    brand,
    label,
    heading,
    ...(code ? [code] : []),
    ...paragraphs,
    ...(rows?.map(([name, value]) => name + ": " + value) ?? []),
    ...actions.map(
      (action) => action.label + ": " + new URL(action.href, safeOrigin).href,
    ),
    privacy,
    "Support: " + safeOrigin + "/contact",
    "Website: " + safeOrigin,
    "Booking policies: " + safeOrigin + "/policies",
  ].join("\n\n");
  return { subject, html, text };
}

export function verificationEmail(origin: string, code: string) {
  if (!/^\d{6}$/.test(code)) throw new Error("Invalid verification code");
  return render({
    origin,
    subject: "Your Escape Verification Code",
    label: "Secure access",
    heading: "Your verification code",
    code,
    paragraphs: [
      "Enter this code on the Track Booking page. It expires in 10 minutes and can be used once.",
      "If you did not request access to your bookings, you can safely ignore this email.",
    ],
    actions: [{ label: "Return to Escape", href: "/track" }],
    privacy:
      "Never share your verification code. Escape staff will never ask you for it.",
  });
}

export type EmailBooking = {
  reference: string;
  name: string;
  plan_name: string;
  starts_at: string;
  ends_at: string;
  status: string;
  payment: string;
  total: number;
  base_price?: number | null;
  discount?: number | null;
  booking_mode?: string;
};

export function bookingEmail(
  origin: string,
  key: string,
  booking: EmailBooking,
  finance: PaymentEvidence,
  variant: "confirmation" | "documents" = "confirmation",
  ticketAvailable = true,
) {
  if (!/^[a-f0-9]{64}$/.test(key))
    throw new Error("Invalid private booking credential");
  const rental = booking.booking_mode === "rental";
  const paid = booking.payment === "received";
  const confirmed =
    paid &&
    ["confirmed", "ready", "rescheduled", "started", "completed"].includes(
      booking.status,
    );
  const documents = variant === "documents";
  const track = "/track#" + key;
  const rows: [string, string][] = [
    ["Booking reference", booking.reference],
    ["Package", booking.plan_name],
    [rental ? "Pickup" : "Session start", ist(booking.starts_at) + " IST"],
    [rental ? "Return" : "Session end", ist(booking.ends_at) + " IST"],
    [
      "Booking status",
      booking.status[0]?.toUpperCase() + booking.status.slice(1),
    ],
    [
      "Payment status",
      paymentStatus(booking) === "no payment required"
        ? "No payment required"
        : paid
          ? "Payment recorded"
          : booking.payment === "refunded"
            ? "Refund recorded"
            : "Awaiting payment",
    ],
  ];
  if (booking.discount) {
    if (booking.base_price != null)
      rows.push(["Package price", money(booking.base_price)]);
    rows.push(["Discount", "−" + money(booking.discount)]);
  }
  rows.push(["Booking total", money(booking.total)]);
  if (paid && booking.total > 0)
    rows.push([
      "Amount received",
      finance.received === null ? "Not recorded" : money(finance.received),
    ]);
  if (paid && finance.routingAdjustment)
    rows.push(["UPI routing adjustment", money(finance.routingAdjustment)]);
  if (paid && finance.method) rows.push(["Payment method", finance.method]);
  if (booking.payment === "refunded" && finance.refund)
    rows.push(["Refund recorded", money(finance.refund)]);
  return render({
    origin,
    subject: documents
      ? "Your Escape booking documents"
      : confirmed
        ? "Booking Confirmed — Your Escape Experience Awaits!"
        : "Your Escape booking update",
    label: documents
      ? "Private documents"
      : confirmed
        ? "Confirmed booking"
        : "Booking update",
    heading: documents
      ? "Your booking documents"
      : confirmed
        ? "Your Escape booking is confirmed"
        : "Your Escape booking status",
    paragraphs: [
      "Hi " + booking.name + ",",
      documents
        ? "Use your private booking page to access the documents available for this reservation."
        : confirmed
          ? rental
            ? "Bring your gaming pass at the scheduled pickup time. Escape staff will confirm collection and return details."
            : "Have your gaming pass ready at your scheduled check-in time. We look forward to seeing you."
          : "Open your booking to see its current status and available next steps.",
    ],
    rows,
    actions: [
      { label: documents ? "Track Booking" : "View My Booking", href: track },
      ...(confirmed && ticketAvailable
        ? [
            {
              label: documents ? "View Gaming Ticket" : "Download Gaming Pass",
              href: "/track?view=ticket#" + key,
            },
          ]
        : []),
      ...(paid || booking.payment === "refunded"
        ? [
            {
              label: documents ? "View Invoice" : "Download Invoice",
              href: "/track?view=invoice#" + key,
            },
          ]
        : []),
      { label: "Contact Support", href: "/contact" },
    ],
    privacy:
      "Keep your private booking link to yourself. Anyone with the link may be able to view your booking documents.",
  });
}

export function deliveryTestEmail(
  origin: string,
  sender: string,
  stamp: string,
) {
  const domain =
    sender.match(/@([a-z0-9.-]+)(?:\s*>\s*)?$/i)?.[1] ?? "Configured sender";
  return render({
    origin,
    subject: "Escape Gaming Arena email integration test",
    label: "Administrator test",
    heading: "Email Integration Successful",
    paragraphs: [
      "If you are reading this, the configured email channel delivered an Escape template. No booking or payment was created.",
    ],
    rows: [
      ["Message status", "Administrator-requested test"],
      ["Sending domain", domain],
      ["Sent", ist(stamp) + " IST"],
    ],
    actions: [{ label: "Visit Escape", href: "/" }],
    privacy:
      "This test contains no customer booking details or sign-in credentials.",
  });
}
