import { paymentMethod } from "./payment-display";

type GatewayPayment = {
  state: string;
  amount: number;
  payable_amount: number | null;
  transaction_ref: string | null;
  verified_at: string | null;
};
export type PaymentRecord = {
  amount: number;
  created_at: string;
  offline_method: string | null;
  gateway_orders: GatewayPayment | null;
};
export type PaymentEvidence = ReturnType<typeof summarizePayment>;

export function summarizePayment(
  booking: {
    total: number;
    payment: string;
    discount?: number | null;
    offline_method?: string | null;
    upi_reference?: string | null;
  },
  ledger: PaymentRecord[],
) {
  const payments = ledger.filter((row) => row.amount > 0);
  const bookedPaid = payments.reduce((sum, row) => sum + row.amount, 0);
  const routingAdjustment = payments.reduce((sum, row) => {
    const order = row.gateway_orders;
    return (
      sum +
      (order?.state === "verified"
        ? (order.payable_amount ?? order.amount) - order.amount
        : 0)
    );
  }, 0);
  const refund = ledger
    .filter((row) => row.amount < 0)
    .reduce((sum, row) => sum - row.amount, 0);
  const methods = new Set(
    payments.map((row) =>
      row.gateway_orders?.state === "verified"
        ? "UPI via FamGateway"
        : paymentMethod({
            total: booking.total,
            offline_method: row.offline_method ?? booking.offline_method,
            upi_reference: booking.upi_reference,
          }),
    ),
  );
  methods.delete("Recorded by Escape");
  const free = booking.total === 0 && booking.payment === "received";
  const method = free
    ? booking.offline_method === "complimentary"
      ? "Complimentary"
      : booking.discount
        ? "Full discount"
        : "No payment required"
    : methods.size > 1
      ? "Multiple payment methods"
      : (methods.values().next().value ??
        (booking.payment !== "unpaid" &&
        (booking.offline_method || booking.upi_reference)
          ? paymentMethod(booking)
          : null));
  const original = payments[0];
  const received = payments.length
    ? bookedPaid + routingAdjustment
    : free || booking.payment === "unpaid"
      ? 0
      : null;
  return {
    received,
    refund,
    routingAdjustment,
    method,
    outstanding:
      booking.payment === "refunded" || received === null
        ? null
        : Math.max(0, booking.total - bookedPaid),
    confirmedAt:
      original?.gateway_orders?.verified_at ?? original?.created_at ?? null,
    reference:
      original?.gateway_orders?.transaction_ref ??
      (booking.payment !== "unpaid" ? (booking.upi_reference ?? null) : null),
  };
}
