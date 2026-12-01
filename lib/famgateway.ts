import { db } from "./db";
import {
  expiryInIst,
  famGatewayRequest,
  orderResponse,
  readVerification,
  rupeesToPaise,
} from "./famgateway-protocol";

export function famGatewayEnabled() {
  if (
    !process.env.FAMGATEWAY_API_KEY ||
    !process.env.ESCAPE_UPI_ID ||
    !process.env.SITE_URL
  )
    return false;
  try {
    return new URL(process.env.SITE_URL).protocol === "https:";
  } catch {
    return false;
  }
}

function request(path: string, body?: object) {
  if (!famGatewayEnabled()) throw Error("FamGateway is not configured.");
  return famGatewayRequest(process.env.FAMGATEWAY_API_KEY!, path, body);
}

export async function reconcileRecentOrders() {
  if (!famGatewayEnabled()) return 0;
  const { data, error } = await db()
    .from("gateway_orders")
    .select("order_id,expires_at")
    .in("state", ["pending", "expired"])
    .gt("expires_at", new Date(Date.now() - 15 * 60000).toISOString())
    .order("expires_at", { ascending: false })
    .limit(12);
  if (error) throw Error("Could not load recent orders.");
  const orders = await Promise.allSettled(
    (data ?? []).map((order) => verifyOrder(order.order_id, "polling")),
  );
  return orders.filter(
    (order) => order.status === "fulfilled" && order.value === "verified",
  ).length;
}

export async function createOrder(amount: number) {
  const webhook = new URL("/api/famgateway/webhook", process.env.SITE_URL).href;
  const { data } = orderResponse.parse(
    await request("/api/create-order", {
      amount: amount / 100,
      webhook_url: webhook,
    }),
  );
  const until = expiryInIst(data.expires_at_ist);
  const validUntil = until ? Date.parse(until) : 0;
  const link = new URL(data.upi_intent);
  const recipient = process.env.ESCAPE_UPI_ID!.trim().toLowerCase();
  if (
    !until ||
    validUntil <= Date.now() ||
    validUntil > Date.now() + 360000 ||
    rupeesToPaise(data.amount) !== amount ||
    rupeesToPaise(data.payable_amount) !== amount ||
    data.upi_id.toLowerCase() !== recipient ||
    link.protocol !== "upi:" ||
    link.hostname !== "pay" ||
    link.searchParams.get("pa")?.toLowerCase() !== recipient ||
    rupeesToPaise(link.searchParams.get("am")) !== amount ||
    link.searchParams.get("cu") !== "INR" ||
    link.searchParams.get("tr") !== data.order_id
  )
    throw Error("Gateway order did not match the booking.");
  return { id: data.order_id, intent: data.upi_intent, until };
}

export async function verifyOrder(
  order: string,
  method: "webhook" | "polling" | "staff check",
  eventUtr?: string,
) {
  const provider = readVerification(
    await request(
      "/api/verify-order.php?" + new URLSearchParams({ order_id: order }),
    ),
    order,
  );
  const client = db();
  if (provider.status === "pending") return "pending";
  if (provider.status === "expired") {
    await client
      .from("gateway_orders")
      .update({ state: "expired" })
      .eq("order_id", order)
      .eq("state", "pending");
    return "expired";
  }
  if (!("utr" in provider) || (eventUtr && provider.utr !== eventUtr))
    throw Error("Verification mismatch");
  const { data, error } = await client.rpc("arena_gateway_reconcile", {
    p_order: order,
    p_amount: provider.amount,
    p_utr: provider.utr,
    p_method: method,
  });
  if (error) throw Error("Payment reconciliation failed.");
  return data as "verified" | "review";
}
