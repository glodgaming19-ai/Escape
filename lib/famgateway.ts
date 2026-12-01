import { db, localMode } from "./db";
import { famGatewayConfig } from "./famgateway-config";
import {
  expiryInIst,
  famGatewayRequest,
  FamGatewayResponseError,
  orderResponse,
  readVerification,
  rupeesToPaise,
} from "./famgateway-protocol";

export const famGatewayEnabled = () => famGatewayConfig().configured;

export function famGatewayAcceptingPayments() {
  const config = famGatewayConfig();
  return config.configured && config.liveEnabled;
}

function request(path: string, body?: object) {
  const config = famGatewayConfig();
  if (!config.configured) throw Error("FamGateway is not configured.");
  return famGatewayRequest(config.apiKey, path, body);
}

export function safeGatewaySettings() {
  const config = famGatewayConfig();
  return {
    apiKeyPresent: Boolean(config.apiKey),
    receivingIdPresent: Boolean(config.recipient),
    receivingIdValid: config.receivingIdValid,
    siteUrlValid: Boolean(config.origin),
    callbackUrl: config.callbackUrl,
    configured: config.configured,
    liveEnabled: config.liveEnabled,
  };
}

export async function checkGatewayStatus() {
  const config = safeGatewaySettings();
  let reachable = false;
  let credentials: "unchecked" | "accepted" | "rejected" | "inconclusive" =
    "unchecked";
  try {
    const response = await fetch("https://famgateway.in/status.php", {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(4500),
    });
    reachable = response.ok;
    void response.body?.cancel().catch(() => {});
  } catch {}

  // Check an existing order without creating an order or reconciling a payment.
  if (config.configured && !localMode()) {
    const { data, error } = await db()
      .from("gateway_orders")
      .select("order_id")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) credentials = "inconclusive";
    if (data) {
      try {
        const payload = await request(
          "/api/verify-order.php?" +
            new URLSearchParams({ order_id: data.order_id }),
        );
        reachable = true;
        readVerification(payload, data.order_id);
        credentials = "accepted";
      } catch (error) {
        if (error instanceof FamGatewayResponseError) {
          reachable = true;
          credentials = [401, 403].includes(error.status)
            ? "rejected"
            : "inconclusive";
        } else credentials = "inconclusive";
      }
    }
  }
  return {
    ...config,
    reachable,
    credentials,
    checkedAt: new Date().toISOString(),
  };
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
  const config = famGatewayConfig();
  if (!config.liveEnabled || !config.callbackUrl || !config.configured)
    throw Error("New FamGateway orders are disabled.");
  const webhook = config.callbackUrl;
  const { data } = orderResponse.parse(
    await request("/api/create-order", {
      amount: amount / 100,
      webhook_url: webhook,
    }),
  );
  const until = expiryInIst(data.expires_at_ist);
  const validUntil = until ? Date.parse(until) : 0;
  const link = new URL(data.upi_intent);
  const recipient = config.recipient;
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
