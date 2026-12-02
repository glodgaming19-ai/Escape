import { readFile } from "node:fs/promises";
import { join } from "node:path";
import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { duration, ist } from "./content";
import { barcodePng } from "./ticket-barcode";

export type Ticket = {
  invoice_number: string;
  code: string;
  issued_at: string;
  expires_at: string;
  redeemed_at: string | null;
};

type InvoiceBooking = {
  reference: string;
  name: string;
  plan_name: string;
  platform: string;
  booking_mode?: "session" | "rental";
  starts_at: string;
  ends_at: string;
  minutes: number;
  total: number;
  payment: string;
  payment_provider: string;
  offline_method?: string | null;
  upi_reference: string | null;
};

export const ticketQR = (code: string) =>
  QRCode.toDataURL(code, { width: 360, margin: 3, errorCorrectionLevel: "M" });

export async function ticketBarcode(code: string) {
  return "data:image/png;base64," + (await barcodePng(code)).toString("base64");
}

export async function invoicePdf(
  booking: InvoiceBooking,
  ticket: Ticket,
  routingAdjustment = 0,
) {
  const pdf = await PDFDocument.create();
  pdf.setTitle("Escape Gaming Arena · " + ticket.invoice_number);
  const page = pdf.addPage([595, 842]);
  const [regular, bold, logoFile] = await Promise.all([
    pdf.embedFont(StandardFonts.Helvetica),
    pdf.embedFont(StandardFonts.HelveticaBold),
    readFile(join(process.cwd(), "public/escape-ticket-logo.png")),
  ]);
  const [logo, barcode, qr] = await Promise.all([
    pdf.embedPng(logoFile),
    pdf.embedPng(await barcodePng(ticket.code)),
    pdf.embedPng(await ticketQR(ticket.code)),
  ]);
  const ink = rgb(0.055, 0.07, 0.14);
  const muted = rgb(0.31, 0.37, 0.47);
  const white = rgb(1, 1, 1);
  const pale = rgb(0.94, 0.96, 0.99);
  const cyan = rgb(0.28, 0.86, 0.98);
  const lavender = rgb(0.65, 0.56, 0.98);
  const text = (
    value: string,
    x: number,
    y: number,
    size = 12,
    color = ink,
    font = regular,
    width = 480,
  ) => {
    const printable =
      value
        .normalize("NFKD")
        .replace(/\p{M}/gu, "")
        .replace(/[^ -~]/g, " ")
        .trim() || "Recorded by Escape";
    let line = printable;
    while (line.length > 1 && font.widthOfTextAtSize(line, size) > width)
      line = line.slice(0, -1);
    page.drawText(line === printable ? line : line.slice(0, -3) + "...", {
      x,
      y,
      size,
      color,
      font,
    });
  };
  const box = (
    x: number,
    y: number,
    width: number,
    height: number,
    color: typeof ink,
  ) => page.drawRectangle({ x, y, width, height, color });
  box(0, 0, 595, 842, white);
  box(0, 659, 595, 183, ink);
  box(0, 657, 595, 2, cyan);
  page.drawImage(logo, {
    x: 38,
    y: 705,
    width: 117,
    height: (117 * logo.height) / logo.width,
  });
  text("ESCAPE GAMING ARENA", 179, 789, 10, cyan, bold);
  text("Booking invoice", 179, 752, 29, white, bold);
  text(ticket.invoice_number, 180, 718, 13, lavender);
  text("ISSUED " + ist(ticket.issued_at) + " IST", 180, 690, 9, white);

  const label = (value: string, x: number, y: number) =>
    text(value, x, y, 9, muted, bold);
  const field = (
    heading: string,
    value: string,
    x: number,
    y: number,
    w = 222,
  ) => {
    label(heading, x, y);
    text(value, x, y - 21, 12, ink, bold, w);
  };
  field("CUSTOMER", booking.name, 43, 620);
  field("BOOKING REFERENCE", booking.reference, 320, 620);
  field("PACKAGE", booking.plan_name, 43, 564);
  field(
    "PLATFORM",
    booking.platform === "ps5" ? "PlayStation 5" : "Gaming PC",
    320,
    564,
  );
  const rental = booking.booking_mode === "rental";
  field(
    rental ? "PICKUP DATE AND TIME (IST)" : "SESSION START (IST)",
    ist(booking.starts_at),
    43,
    508,
  );
  field(
    rental ? "EXPECTED RETURN (IST)" : "SESSION END (IST)",
    ist(booking.ends_at) + "  /  " + duration(booking.minutes),
    320,
    508,
  );
  field(
    "PAYMENT METHOD",
    booking.offline_method === "cash"
      ? "Cash"
      : booking.offline_method === "upi"
        ? "Direct UPI"
        : booking.offline_method === "other"
          ? "Offline payment"
          : booking.total === 0
            ? "Complimentary"
            : booking.payment_provider === "famgateway"
              ? "UPI via FamGateway"
              : booking.upi_reference
                ? "UPI verified by Escape"
                : "Recorded by Escape",
    43,
    453,
  );
  field(
    "TRANSACTION REFERENCE",
    booking.upi_reference ?? "Recorded by Escape",
    320,
    453,
  );

  box(43, 343, 509, 60, pale);
  label(
    booking.payment === "refunded" ? "ORIGINAL AMOUNT" : "AMOUNT PAID",
    58,
    380,
  );
  text(
    "INR " + ((booking.total + routingAdjustment) / 100).toFixed(2),
    58,
    355,
    20,
    ink,
    bold,
  );
  if (routingAdjustment) {
    text(
      "Invoice total  INR " + (booking.total / 100).toFixed(2),
      286,
      376,
      10,
      ink,
      bold,
    );
    text(
      "UPI routing adjustment  INR " + (routingAdjustment / 100).toFixed(2),
      286,
      357,
      10,
      muted,
    );
  } else
    text(
      booking.payment === "refunded" ? "REFUNDED" : "PAYMENT VERIFIED",
      397,
      369,
      10,
      ink,
      bold,
    );

  box(43, 139, 509, 173, ink);
  text(
    rental ? "TAKE-HOME PS5 PICKUP TICKET" : "ADMISSION TICKET",
    59,
    286,
    13,
    cyan,
    bold,
  );
  text(
    rental
      ? "Present this ticket when collecting the console."
      : "Present this barcode at the front desk.",
    59,
    264,
    11,
    white,
  );
  box(58, 166, 479, 80, white);
  const scale = Math.min(465 / barcode.width, 70 / barcode.height);
  page.drawImage(barcode, {
    x: (595 - barcode.width * scale) / 2,
    y: 206 - (barcode.height * scale) / 2,
    width: barcode.width * scale,
    height: barcode.height * scale,
  });
  text("Single redemption  /  Staff validation required", 59, 149, 8, white);
  text(
    "Unredeemed ticket expires " + ist(ticket.expires_at) + " IST.",
    43,
    106,
    10,
    ink,
    bold,
  );
  text(
    rental
      ? "Return the console by the expected return time. Keep this ticket private."
      : "The scheduled booking window applies. Keep the barcode private.",
    43,
    85,
    10,
    muted,
  );
  page.drawImage(qr, { x: 463, y: 38, width: 86, height: 86 });
  text("Escape Gaming Arena  /  Pune, India", 43, 48, 10, muted);
  return pdf.save();
}
