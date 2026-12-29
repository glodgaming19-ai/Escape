export function paymentStatus(booking: { total: number; payment: string }) {
  return booking.payment === "received" && booking.total === 0
    ? "no payment required"
    : booking.payment;
}

export function paymentMethod(booking: {
  total: number;
  payment_provider?: string;
  offline_method?: string | null;
  upi_reference?: string | null;
}) {
  if (booking.total === 0) return "No payment required";
  if (booking.offline_method === "cash") return "Cash";
  if (booking.offline_method === "upi") return "Direct UPI";
  if (booking.offline_method === "other") return "Offline payment";
  if (booking.payment_provider === "famgateway") return "UPI via FamGateway";
  if (booking.upi_reference) return "UPI verified by Escape";
  return "Recorded by Escape";
}
const art: Record<string, string> = {
  quick: "quick",
  mini: "mini",
  standard: "standard",
  marathon: "marathon",
  ultimate: "ultimate",
  minecraft: "minecraft",
  "ps5-2h": "ps5-2h",
  "ps5-4h": "ps5-4h",
  "ps5-6h": "ps5-6h",
  "ps5-8h": "ps5-8h",
  "ps5-10h": "ps5-10h",
  "ps5-12h": "ps5-12h",
  "ps5-24h": "ps5-24h-hd",
};
export function passArtwork(plan?: string | null, platform?: string) {
  return (
    "/packages/" +
    (art[plan ?? ""] ??
      (platform === "pc" ? "platform-pc-hd" : "platform-ps5-hd")) +
    ".webp"
  );
}
