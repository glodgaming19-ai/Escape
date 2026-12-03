import { summarizePayment } from "./booking-finance";
import {
  bookingEmail,
  deliveryTestEmail,
  verificationEmail,
  type EmailBooking,
} from "./email-templates";

export const emailPreviews = {
  confirmation: "Booking confirmation",
  verification: "Email verification",
  documents: "Ticket and invoice delivery",
  test: "Administrator test",
} as const;
export type EmailPreview = keyof typeof emailPreviews;
const origin = "https://escape.glodcore.in";
const sample: EmailBooking = {
  name: "Aarav Demo",
  reference: "ESC-SAMPLE-1042",
  plan_name: "Marathon PS5 Session",
  starts_at: "2026-12-23T16:30:00+05:30",
  ends_at: "2026-12-23T19:30:00+05:30",
  payment: "received",
  status: "confirmed",
  base_price: 51000,
  discount: 4000,
  total: 47000,
};
const ledger = [
  {
    amount: 47000,
    created_at: "2026-12-03T16:30:00+05:30",
    offline_method: "cash",
    gateway_orders: null,
  },
];
export function emailPreview(template: EmailPreview) {
  if (template === "verification") return verificationEmail(origin, "482719");
  if (template === "test")
    return deliveryTestEmail(
      origin,
      "Escape <sample@tickets.glodcore.in>",
      "2026-12-03T16:30:00+05:30",
    );
  return bookingEmail(
    origin,
    "0".repeat(64),
    sample,
    summarizePayment(sample, ledger),
    template,
  );
}
