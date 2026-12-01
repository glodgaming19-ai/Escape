import QRCode from "qrcode";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { duration, ist } from "./content";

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
  starts_at: string;
  ends_at: string;
  minutes: number;
  total: number;
  payment: string;
  upi_reference: string | null;
};

export const ticketQR = (code: string) =>
  QRCode.toDataURL(code, { width: 360, margin: 3, errorCorrectionLevel: "M" });

export async function invoicePdf(
  booking: InvoiceBooking,
  ticket: Ticket,
  routingAdjustment = 0,
) {
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.08, 0.13, 0.2);
  const muted = rgb(0.32, 0.39, 0.48);
  const text = (
    value: string,
    x: number,
    y: number,
    size = 12,
    strong = false,
    color = ink,
  ) => {
    const printable = value
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .replace(/[^ -~]/g, " ");
    page.drawText(printable, {
      x,
      y,
      size,
      font: strong ? bold : font,
      color,
      maxWidth: 495,
    });
  };

  page.drawRectangle({ x: 0, y: 680, width: 595, height: 162, color: ink });
  text("ESCAPE GAMING ARENA", 48, 778, 24, true, rgb(0.44, 0.9, 1));
  text("Booking invoice", 48, 741, 18, true, rgb(1, 1, 1));
  text(ticket.invoice_number, 48, 714, 12, false, rgb(0.8, 0.85, 0.95));
  const rows = [
    ["Booking ID", booking.reference],
    ["Customer", booking.name],
    ["Gaming package", booking.plan_name],
    ["Device", booking.platform === "ps5" ? "PlayStation 5" : "Gaming PC"],
    ["Scheduled start", ist(booking.starts_at) + " IST"],
    ["Scheduled end", ist(booking.ends_at) + " IST"],
    ["Duration", duration(booking.minutes)],
    [
      "Payment status",
      booking.payment === "refunded" ? "Refunded" : "Verified",
    ],
    ["Transaction reference", booking.upi_reference ?? "Recorded by Escape"],
    ["Issued", ist(ticket.issued_at) + " IST"],
  ];
  rows.forEach(([label, value], i) => {
    const y = 638 - i * 33;
    text(label, 48, y, 10, true, muted);
    text(value, 201, y, 12, false);
    page.drawLine({
      start: { x: 48, y: y - 9 },
      end: { x: 546, y: y - 9 },
      color: rgb(0.9, 0.92, 0.95),
      thickness: 0.6,
    });
  });
  text(
    routingAdjustment
      ? "Invoice total"
      : booking.payment === "refunded"
        ? "Original amount"
        : "Total paid",
    48,
    287,
    12,
    true,
  );
  text("INR " + (booking.total / 100).toFixed(2), 201, 282, 24, true);
  if (routingAdjustment) {
    text("FamGateway routing adjustment", 48, 257, 10, false, muted);
    text("INR " + (routingAdjustment / 100).toFixed(2), 201, 257, 11, false);
  }
  text("Ticket validity and conditions", 48, 223, 12, true);
  text(
    "Unredeemed ticket expires " + ist(ticket.expires_at) + " IST.",
    48,
    199,
    11,
  );
  text(
    "The scheduled slot still applies. Tickets permit one redemption only.",
    48,
    179,
    11,
  );
  text("Refunded or cancelled bookings cannot be redeemed.", 48, 159, 11);
  text(
    "Use your private tracking link to display the live gaming ticket.",
    48,
    139,
    11,
  );
  return await pdf.save();
}
