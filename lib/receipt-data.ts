import type { db } from "./db";
import type { PaymentRecord } from "./booking-finance";

export function paymentRows(
  client: ReturnType<typeof db>,
  bookingIds: string[],
) {
  return client
    .from("payments")
    .select(
      "booking_id,amount,created_at,offline_method,gateway_orders(state,amount,payable_amount,transaction_ref,verified_at)",
    )
    .in("booking_id", bookingIds)
    .order("created_at")
    .order("id")
    .returns<(PaymentRecord & { booking_id: string })[]>();
}

export async function receiptLedger(
  client: ReturnType<typeof db>,
  bookingId: string,
) {
  return paymentRows(client, [bookingId]);
}
