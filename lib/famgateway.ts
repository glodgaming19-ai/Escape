import { db, localMode } from "./db";
import { famGatewayConfig } from "./famgateway-config";
import {
  famGatewayResponse,
  FamGatewayResponseError,
  readVerificationResponse,
} from "./famgateway-protocol";

export const famGatewayEnabled = () => famGatewayConfig().configured;

export function famGatewayAcceptingPayments() {
  const config = famGatewayConfig();
  return config.configured && config.liveEnabled;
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
        await providerVerification(data.order_id);
        reachable = true;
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
  await reconcileCheckoutAttempts();
  return orders.filter(
    (order) => order.status === "fulfilled" && order.value === "verified",
  ).length;
}

const diagnosticFields =
  "id,purpose,state,stage,failed_validation,error_code,provider_http_status,provider_response_status,provider_order_id,created_at,failed_at,checked_at,order_timing";

export async function checkoutDiagnostics() {
  if (localMode()) return { available: true, latest: null, open: [] };
  const table = () => db().from("gateway_checkout_attempts");
  const [failure, open] = await Promise.all([
    table()
      .select(diagnosticFields)
      .not("failed_at", "is", null)
      .order("failed_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    table()
      .select(diagnosticFields)
      .or(
        "state.in.(unknown,orphan,review),and(state.in.(starting,identified),created_at.lt." +
          new Date(Date.now() - 120000).toISOString() +
          ")",
      )
      .order("created_at", { ascending: false })
      .limit(20),
  ]);
  return {
    available: !failure.error && !open.error,
    latest: failure.data,
    open: open.data ?? [],
  };
}

export async function verifyOrphanOrder(order: string, eventUtr?: string) {
  const table = () => db().from("gateway_checkout_attempts");
  const { data, error } = await table()
    .select("state")
    .eq("provider_order_id", order)
    .maybeSingle();
  if (error) throw Error("Could not read unlinked provider order.");
  if (!data || !["orphan", "expired", "review"].includes(data.state))
    return null;
  if (data.state === "review") return "review";

  const provider = await providerVerification(order);
  if (
    provider.status === "success" &&
    (!("utr" in provider) || (eventUtr && provider.utr !== eventUtr))
  )
    throw Error("Verification mismatch");

  // An unlinked order has no published QR or usable checkout. A bank credit
  // for it always goes to staff review, even if its amount looks correct.
  const state =
    provider.status === "success"
      ? "review"
      : provider.status === "expired" || data.state === "expired"
        ? "expired"
        : "orphan";
  const result = await table()
    .update({ state, checked_at: new Date().toISOString() })
    .eq("provider_order_id", order)
    .eq("state", data.state)
    .select("state")
    .maybeSingle();
  if (result.error) throw Error("Could not update unlinked provider order.");
  if (!result.data) return verifyOrphanOrder(order, eventUtr);
  return state === "orphan" ? "pending" : state;
}

async function providerVerification(order: string) {
  const config = famGatewayConfig();
  if (!config.configured) throw Error("FamGateway is not configured.");
  const response = await famGatewayResponse(
    config.apiKey,
    "/api/verify-order.php?" + new URLSearchParams({ order_id: order }),
  );
  if (!response.ok && response.status !== 408)
    throw new FamGatewayResponseError(response.status);
  // Accept the documented 408 expired reply, without accepting a proxy timeout.
  return readVerificationResponse(
    await response.json(),
    order,
    response.status,
  );
}

async function reconcileCheckoutAttempts() {
  const client = db();
  const age = (ms: number) => new Date(Date.now() - ms).toISOString();
  const { data: stalled, error } = await client
    .from("gateway_checkout_attempts")
    .select("id,provider_order_id,provider_http_status,stage")
    .in("state", ["starting", "identified"])
    .lt("created_at", age(120000))
    .limit(12);
  if (error) throw Error("Could not load interrupted checkout attempts.");
  await Promise.all(
    (stalled ?? []).map(async (attempt) => {
      const { error } = await client.rpc("arena_checkout_fail", {
        p_attempt: attempt.id,
        p_order: attempt.provider_order_id,
        p_status: attempt.provider_http_status,
        p_response: null,
        p_stage: attempt.stage,
        p_field: null,
        p_code: "interrupted",
        p_may_exist: attempt.stage !== "checkout started",
      });
      if (error)
        console.error("FamGateway interrupted checkout cleanup failed", {
          attempt: attempt.id,
        });
    }),
  );

  const { data: unlinked, error: orphanError } = await client
    .from("gateway_checkout_attempts")
    .select("provider_order_id")
    .eq("state", "orphan")
    .order("checked_at", { ascending: true, nullsFirst: true })
    .limit(12);
  if (orphanError) throw Error("Could not load unlinked provider orders.");
  await Promise.all(
    (unlinked ?? []).map(async (row) => {
      try {
        await verifyOrphanOrder(row.provider_order_id);
      } catch {
        // Back off repeated provider or transport errors without hiding them from staff.
        await client
          .from("gateway_checkout_attempts")
          .update({ checked_at: new Date().toISOString() })
          .eq("provider_order_id", row.provider_order_id)
          .eq("state", "orphan");
        console.error("FamGateway unlinked order verification failed");
      }
    }),
  );
}

export async function verifyOrder(
  order: string,
  method: "webhook" | "polling" | "staff check",
  eventUtr?: string,
) {
  const provider = await providerVerification(order);
  const client = db();
  if (provider.status === "pending") return "pending";
  if (provider.status === "expired") {
    const { data, error } = await client.rpc("arena_gateway_mark_expired", {
      p_order: order,
    });
    if (error) throw Error("Could not release the expired checkout.");
    return data as "expired" | "verified" | "review";
  }
  if (!("utr" in provider) || (eventUtr && provider.utr !== eventUtr))
    throw Error("Verification mismatch");
  const { data, error } = await client.rpc("arena_gateway_reconcile_amounts", {
    p_order: order,
    p_amount: provider.amount,
    p_payable: provider.payable,
    p_utr: provider.utr,
    p_method: method,
  });
  if (error) throw Error("Payment reconciliation failed.");
  return data as "verified" | "review";
}
