import { readFile } from "node:fs/promises";
import { join } from "node:path";
import QRCode from "qrcode";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { duration, ist, settings } from "./content";
import { barcodePng } from "./ticket-barcode";
import { summarizePayment, type PaymentRecord } from "./booking-finance";

export type Ticket = {
  invoice_number: string;
  code: string;
  issued_at: string;
  expires_at: string;
  redeemed_at: string | null;
};
export type DocumentBooking = {
  reference: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  plan_name: string;
  plan_id?: string | null;
  platform: string;
  starts_at: string;
  ends_at: string;
  minutes: number;
  total: number;
  base_price?: number;
  discount?: number;
  coupon_id?: string | null;
  additional_charges?: number;
  payment: string;
  payment_provider: string;
  offline_method?: string | null;
  upi_reference?: string | null;
  booking_mode?: "session" | "rental";
};
const ink = rgb(0.055, 0.085, 0.15),
  slate = rgb(0.29, 0.36, 0.47),
  line = rgb(0.84, 0.88, 0.92),
  pale = rgb(0.95, 0.97, 0.99),
  cyan = rgb(0.025, 0.4, 0.51),
  white = rgb(1, 1, 1);
const asset = (...parts: string[]) =>
  readFile(join(process.cwd(), "public", ...parts));
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const clean = (value: string) =>
  value
    .normalize("NFC")
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
const rupees = (n: number) =>
  "INR " +
  new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n === 0 ? 0 : n / 100);

function typography(
  page: PDFPage,
  regular: PDFFont,
  bold: PDFFont,
  devanagari: PDFFont,
) {
  const supported = new Set(regular.getCharacterSet());
  return (
    value: string,
    x: number,
    y: number,
    size = 11,
    options: {
      bold?: boolean;
      color?: ReturnType<typeof rgb>;
      width?: number;
      right?: boolean;
    } = {},
  ) => {
    const latin = options.bold ? bold : regular;
    const width = options.width ?? 510;
    const clusters = Array.from(
      graphemes.segment(clean(value)),
      (part) => part.segment,
    );
    function measure(parts: string[]) {
      const runs: { font: PDFFont; text: string }[] = [];
      for (const part of parts) {
        const isDevanagari = /[ऀ-ॿ]/.test(part);
        const font = isDevanagari ? devanagari : latin;
        const content = isDevanagari
          ? part
          : Array.from(part, (ch) =>
              supported.has(ch.codePointAt(0)!) ? ch : "?",
            ).join("");
        const last = runs.at(-1);
        if (last?.font === font) last.text += content;
        else runs.push({ font, text: content });
      }
      return runs.map((run) => ({
        ...run,
        width: run.font.widthOfTextAtSize(run.text, size),
      }));
    }
    const total = (runs: ReturnType<typeof measure>) =>
      runs.reduce((sum, run) => sum + run.width, 0);
    let runs = measure(clusters);
    if (total(runs) > width) {
      do {
        clusters.pop();
        runs = measure([...clusters, "…"]);
      } while (clusters.length && total(runs) > width);
    }
    let cursor = options.right ? x - total(runs) : x;
    for (const run of runs) {
      page.drawText(run.text, {
        x: cursor,
        y,
        size,
        font: run.font,
        color: options.color ?? ink,
      });
      cursor += run.width;
    }
  };
}
async function paper(w = 595, h = 842) {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const page = doc.addPage([w, h]);
  const [regular, bold, devanagari, mark] = await Promise.all([
    asset("document-fonts", "NotoSans-Regular.ttf").then((buf) =>
      doc.embedFont(buf, { subset: true }),
    ),
    asset("document-fonts", "NotoSans-Bold.ttf").then((buf) =>
      doc.embedFont(buf, { subset: true }),
    ),
    asset("document-fonts", "NotoSansDevanagari-Regular.ttf").then((buf) =>
      doc.embedFont(buf, { subset: true }),
    ),
    asset("escape-ticket-logo.png").then((buf) => doc.embedPng(buf)),
  ]);
  return { doc, page, mark, text: typography(page, regular, bold, devanagari) };
}
function siteAddress() {
  try {
    const url = new URL(process.env.SITE_URL ?? "");
    if (url.protocol === "https:") return url.hostname;
  } catch {}
  return "escape.glodcore.in";
}

export const ticketQR = (code: string) =>
  QRCode.toDataURL(code, { width: 360, margin: 3, errorCorrectionLevel: "M" });
export async function ticketBarcode(code: string) {
  return "data:image/png;base64," + (await barcodePng(code)).toString("base64");
}
export function admissionAvailable(
  booking: { payment: string; status: string; ends_at: string },
  ticket: Ticket,
) {
  return (
    booking.payment === "received" &&
    !ticket.redeemed_at &&
    Date.parse(ticket.expires_at) > Date.now() &&
    Date.parse(booking.ends_at) > Date.now() &&
    !["cancelled", "rejected", "expired", "no-show"].includes(booking.status)
  );
}

export async function invoicePdf(
  booking: DocumentBooking,
  ticket: Ticket,
  ledger: PaymentRecord[] = [],
  business: { contactPhone: string; location: string } = settings,
) {
  const { doc, page, text, mark } = await paper();
  const payment = summarizePayment(booking, ledger);
  doc.setTitle("Escape Gaming Arena receipt " + ticket.invoice_number);
  const rectangle = (
    x: number,
    y: number,
    width: number,
    height: number,
    color = pale,
  ) => page.drawRectangle({ x, y, width, height, color });
  const rule = (y: number) =>
    page.drawLine({
      start: { x: 44, y },
      end: { x: 551, y },
      color: line,
      thickness: 1,
    });
  const textLabel = (v: string, x: number, y: number) =>
    text(v, x, y, 9, { bold: true, color: slate });
  rectangle(0, 837, 595, 5, cyan);
  page.drawImage(mark, {
    x: 44,
    y: 746,
    width: 73,
    height: (73 * mark.height) / mark.width,
  });
  text("ESCAPE GAMING ARENA", 129, 788, 12, { bold: true });
  text(siteAddress(), 129, 766, 10, { color: slate });
  text("Booking receipt", 550, 789, 21, { bold: true, right: true });
  text(ticket.invoice_number, 550, 767, 11, {
    right: true,
    color: cyan,
    bold: true,
  });
  text("Issued " + ist(ticket.issued_at) + " IST", 550, 746, 10, {
    right: true,
    color: slate,
  });
  rule(725);
  textLabel("CUSTOMER", 44, 704);
  text(booking.name, 44, 684, 14, { bold: true, width: 249 });
  if (booking.email)
    text(booking.email, 44, 665, 10, { color: slate, width: 249 });
  if (booking.phone) text(booking.phone, 44, 649, 10, { color: slate });
  textLabel("BOOKING REFERENCE", 320, 704);
  text(booking.reference, 320, 684, 13, { bold: true, width: 230 });
  textLabel("PAYMENT STATUS", 320, 665);
  text(
    booking.payment === "refunded"
      ? "Refund recorded"
      : booking.payment === "unpaid"
        ? "Payment pending"
        : booking.total === 0
          ? "No payment required"
          : "Payment recorded",
    320,
    649,
    11,
    { bold: true, color: cyan },
  );
  rule(631);
  textLabel(
    booking.booking_mode === "rental"
      ? "TAKE-HOME PS5 RENTAL"
      : "GAMING SESSION",
    44,
    609,
  );
  text(booking.plan_name, 44, 588, 15, { bold: true });
  const rental = booking.booking_mode === "rental";
  textLabel(rental ? "PICKUP (IST)" : "SESSION START (IST)", 44, 563);
  textLabel(rental ? "EXPECTED RETURN (IST)" : "SESSION END (IST)", 320, 563);
  text(ist(booking.starts_at), 44, 545, 11);
  text(ist(booking.ends_at), 320, 545, 11);
  text(
    booking.platform.toUpperCase() + " · " + duration(booking.minutes),
    44,
    526,
    10,
    { color: slate },
  );
  rectangle(44, 478, 507, 30);
  textLabel("DESCRIPTION", 56, 489);
  text("AMOUNT", 539, 489, 9, { right: true, bold: true, color: slate });
  const items: [string, number][] = [
    ...(booking.base_price == null
      ? []
      : [["Package price", booking.base_price] as [string, number]]),
    [
      booking.coupon_id ? "Discount · " + booking.coupon_id : "Discount",
      -(booking.discount ?? 0),
    ],
    ["Additional charges", booking.additional_charges ?? 0],
    ["Booking total", booking.total],
  ];
  if (payment.routingAdjustment)
    items.push(["UPI routing adjustment", payment.routingAdjustment]);
  items.forEach(([label, value], i) => {
    const y = 456 - i * 21;
    text(label, 56, y, 10, { width: 325, bold: label === "Booking total" });
    text(rupees(value), 539, y, 10, { right: true });
    rule(y - 8);
  });
  const totalY = 445 - items.length * 21;
  rectangle(44, totalY - 10, 507, 30);
  text(
    booking.total === 0 ? "Final amount" : "Amount received",
    56,
    totalY,
    11,
    { bold: true },
  );
  text(
    payment.received === null ? "Not recorded" : rupees(payment.received),
    539,
    totalY,
    15,
    {
      bold: true,
      right: true,
      color: cyan,
    },
  );
  let row = totalY - 28;
  if (booking.payment === "refunded" || payment.refund > 0) {
    text("Refund recorded", 56, row, 10, { bold: true });
    text(
      payment.refund > 0 ? rupees(payment.refund) : "Amount not recorded",
      539,
      row,
      10,
      { right: true },
    );
    row -= 20;
  }
  if (payment.outstanding !== null && payment.outstanding > 0) {
    text("Outstanding balance", 56, row, 10, { bold: true });
    text(rupees(payment.outstanding), 539, row, 10, { right: true });
    row -= 20;
  }
  textLabel("PAYMENT METHOD", 44, row - 4);
  text(payment.method ?? "Not recorded", 44, row - 22, 11, {
    bold: true,
    width: 250,
  });
  if (payment.reference) {
    textLabel("TRANSACTION REFERENCE", 320, row - 4);
    text(payment.reference, 320, row - 22, 10, { bold: true, width: 230 });
  }
  if (payment.confirmedAt)
    text(
      "Payment recorded " + ist(payment.confirmedAt) + " IST",
      44,
      row - 40,
      9,
      { color: slate },
    );
  rule(139);
  textLabel("ESCAPE GAMING ARENA", 44, 118);
  text(business.location, 44, 101, 10, { color: slate });
  text(
    [business.contactPhone, siteAddress()].filter(Boolean).join("  |  "),
    44,
    84,
    10,
    { color: slate },
  );
  text(
    "Keep this receipt for your records. Use the separate gaming pass for check-in.",
    44,
    61,
    9,
    { color: slate },
  );
  text("Booking and rental terms: " + siteAddress() + "/policies", 44, 46, 9, {
    color: slate,
  });
  return doc.save();
}

export async function admissionPdf(booking: DocumentBooking, ticket: Ticket) {
  const { doc, page, text, mark } = await paper(595, 720);
  doc.setTitle("Escape gaming pass " + booking.reference);
  const rental = booking.booking_mode === "rental";
  const theme = rental
    ? "ps5-24h"
    : booking.platform === "pc"
      ? "platform-pc"
      : "platform-ps5";
  const cover = await doc.embedJpg(await asset("ticket-art", theme + ".jpg"));
  const [barcode, qr] = await Promise.all([
    barcodePng(ticket.code).then((value) => doc.embedPng(value)),
    QRCode.toBuffer(ticket.code, {
      width: 360,
      margin: 4,
      errorCorrectionLevel: "M",
    }).then((value) => doc.embedPng(value)),
  ]);
  const accent = rental
    ? rgb(0.64, 0.36, 0.9)
    : booking.platform === "pc"
      ? rgb(0.19, 0.7, 0.69)
      : rgb(0.14, 0.59, 0.85);
  page.drawRectangle({ x: 0, y: 493, width: 595, height: 227, color: ink });
  page.drawImage(cover, { x: 224, y: 493, width: 371, height: 227 });
  page.drawRectangle({
    x: 0,
    y: 493,
    width: 595,
    height: 227,
    color: ink,
    opacity: 0.48,
  });
  page.drawRectangle({ x: 0, y: 489, width: 595, height: 4, color: accent });
  page.drawImage(mark, {
    x: 40,
    y: 631,
    width: 78,
    height: (78 * mark.height) / mark.width,
  });
  text("ESCAPE GAMING ARENA", 40, 613, 11, { bold: true, color: white });
  text(rental ? "PS5 pickup pass" : "Gaming admission pass", 40, 571, 27, {
    bold: true,
    color: white,
  });
  text(booking.reference, 40, 541, 12, { bold: true, color: white });
  text("CONFIRMED", 550, 514, 10, { bold: true, color: white, right: true });
  text(booking.plan_name, 40, 454, 19, { bold: true });
  text(booking.name + "  |  " + duration(booking.minutes), 40, 430, 11, {
    color: slate,
  });
  text(rental ? "PICKUP (IST)" : "SESSION START (IST)", 40, 398, 9, {
    bold: true,
    color: slate,
  });
  text(rental ? "EXPECTED RETURN (IST)" : "SESSION END (IST)", 310, 398, 9, {
    bold: true,
    color: slate,
  });
  text(ist(booking.starts_at), 40, 378, 12, { bold: true });
  text(ist(booking.ends_at), 310, 378, 12, { bold: true });
  text("ADMISSION BARCODE", 40, 345, 11, { bold: true, color: cyan });
  const scale = Math.min(514 / barcode.width, 69 / barcode.height);
  page.drawImage(barcode, {
    x: (595 - barcode.width * scale) / 2,
    y: 257,
    width: barcode.width * scale,
    height: barcode.height * scale,
  });
  page.drawRectangle({ x: 40, y: 91, width: 515, height: 142, color: pale });
  page.drawImage(qr, { x: 52, y: 102, width: 116, height: 116 });
  text("ALTERNATIVE CHECK-IN QR", 190, 193, 11, { bold: true, color: cyan });
  text("Valid until " + ist(ticket.expires_at) + " IST", 190, 169, 11, {
    bold: true,
  });
  text(
    rental
      ? "Show during your scheduled pickup window."
      : "Show during your scheduled session window.",
    190,
    144,
    10,
    { color: slate },
  );
  text("For one check-in. Keep this pass private.", 190, 124, 10, {
    color: slate,
  });
  text("Escape Gaming Arena, Pune  |  " + siteAddress(), 40, 54, 9, {
    color: slate,
  });
  return doc.save();
}
