export type Payment = {
  type: string;
  amount: number;
  method: string;
  reference: string;
  at: number;
  evidence: string;
  verified: boolean;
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
  const due = charge(o) - revenue,
    security = o.deposit - held;
  return {
    revenue,
    held,
    due,
    security,
    paid: due <= 0 && security <= 0,
    refunded: sum("Deposit refund"),
    deductions: sum("Deduction"),
    status: o.payments.some((p) => p.type === "Pending refund")
      ? "Refund pending"
      : !revenue && !charge(o) && !o.deposit
        ? "No payment required"
        : o.payments.at(-1)?.type === "Failed" && (due > 0 || security > 0)
          ? "Payment failed"
          : sum("Refund") && revenue === 0
            ? "Refunded"
            : due <= 0 && security <= 0
              ? "Paid"
              : revenue
                ? "Part paid"
                : "Unpaid",
  };
}
