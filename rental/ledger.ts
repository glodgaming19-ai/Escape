export type Payment = {
  type: string;
  amount: number;
  method: string;
  reference: string;
  at: number;
  evidence: string;
  verified: boolean;
  settles?: string;
  settledAmount?: number;
};
export type Price = {
  base: number;
  extras: number;
  discount: number;
  deposit: number;
  games: number;
};
export const charge = (o: Price) => o.base + o.extras + o.games - o.discount;
export function balance(o: Price & { payments: Payment[] }) {
  const sum = (type: string) =>
    o.payments
      .filter((p) => p.verified && p.type === type)
      .reduce((a, p) => a + p.amount, 0);
  const revenue = sum("Rental") - sum("Refund"),
    held = sum("Deposit") - sum("Deposit refund") - sum("Deduction");
  const pending = o.payments.reduce(
    (total, p) =>
      total +
      (p.type === "Pending refund" ? p.amount - (p.settledAmount || 0) : 0),
    0,
  );
  const due = charge(o) - revenue - sum("Test payment"),
    security = o.deposit - held;
  const latest = o.payments.at(-1)?.type;
  return {
    revenue,
    held,
    due,
    security,
    pending,
    paid: !pending && due <= 0 && security <= 0,
    refunded: sum("Deposit refund"),
    deductions: sum("Deduction"),
    status:
      pending > 0
        ? "Refund pending"
        : !revenue && !charge(o) && !o.deposit
          ? "No payment required"
          : latest === "Processing" && (due > 0 || security > 0)
            ? "Payment processing"
            : latest === "Cancelled" && (due > 0 || security > 0)
              ? "Payment cancelled"
              : latest === "Failed" && (due > 0 || security > 0)
                ? "Payment failed"
                : sum("Refund") && revenue === 0
                  ? "Refunded"
                  : sum("Refund") && due > 0
                    ? "Partially refunded"
                    : due <= 0 && security <= 0
                      ? "Paid"
                      : revenue
                        ? "Part paid"
                        : "Unpaid",
  };
}
