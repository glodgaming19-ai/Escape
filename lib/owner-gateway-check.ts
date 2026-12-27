import { db } from "./db";
import { famGatewayConfig } from "./famgateway-config";
import { productionSite } from "./site";
import { openSession, verify, type signedNotice } from "../rental/gateway";

type Notice = Extract<ReturnType<typeof signedNotice>, { kind: "live" }>;
export type Diagnostic = {
  provider_id: string | null;
  deadline: number | null;
  transaction_id: string | null;
  utr: string | null;
  verified_at: string | null;
};
const table = () => db().from("owner_gateway_check");
const fields = "provider_id,deadline,transaction_id,utr,verified_at";

export function armed(
  role: string | undefined,
  env = process.env,
  now = Date.now(),
) {
  const config = famGatewayConfig(env);
  const until = Date.parse(env.FAMGATEWAY_DIAGNOSTIC_UNTIL || "");
  return (
    role === "owner" &&
    env.VERCEL_ENV === "production" &&
    config.configured &&
    config.origin === productionSite &&
    config.liveEnabled &&
    env.RENTAL_BOOKINGS_ENABLED === "false" &&
    env.RENTAL_FAMGATEWAY_ENABLED === "false" &&
    until > now &&
    until - now <= 3600000
  );
}

export async function diagnostic(): Promise<Diagnostic | null> {
  const { data, error } = await table()
    .select(fields)
    .eq("singleton", true)
    .maybeSingle();
  if (error) throw Error("Diagnostic storage unavailable");
  return data;
}

// No retry, even on timeout. The database singleton is claimed before the provider POST.
export async function startDiagnostic(user: { id: string; role: string }) {
  if (!armed(user.role)) throw Error("Disabled");
  const { error } = await table().insert({ requested_by: user.id });
  if (error || !armed(user.role)) throw Error("Creation locked");
  const result = await openSession(
    { amount: 100, state: "creating", started: Date.now() },
    famGatewayConfig(),
    fetch,
    Date.now,
    "/admin/gateway-check",
  );
  const saved = await table()
    .update({
      provider_id: result.id ?? null,
      deadline: result.state === "pending" ? result.deadline : null,
    })
    .eq("singleton", true)
    .is("provider_id", null)
    .select(fields)
    .single();
  if (saved.error) throw Error("Reconcile at provider");
}

// Called only after the webhook has authenticated the raw provider bytes.
// Never promote a browser return, a synthetic event or a lookup alone.
export async function receiveDiagnostic(
  event: Notice,
  transport?: typeof fetch,
) {
  if (event.amount !== 100 || !process.env.FAMGATEWAY_DIAGNOSTIC_UNTIL)
    return false;
  const { data, error } = await table()
    .update({ transaction_id: event.transaction, utr: event.utr })
    .eq("provider_id", event.id)
    .not("deadline", "is", null)
    .is("utr", null)
    .select(fields)
    .maybeSingle();
  if (error) return false;
  const row = data ?? (await diagnostic());
  if (
    !row ||
    row.provider_id !== event.id ||
    row.utr !== event.utr ||
    row.transaction_id !== event.transaction
  )
    return false;
  return confirmDiagnostic(row, transport);
}

export async function confirmDiagnostic(
  row: Diagnostic,
  transport?: typeof fetch,
) {
  const config = famGatewayConfig();
  if (
    !row.provider_id ||
    !row.transaction_id ||
    !row.utr ||
    !row.deadline ||
    !config.configured ||
    config.origin !== productionSite ||
    process.env.VERCEL_ENV !== "production"
  )
    return false;
  if (row.verified_at) return true;
  const notice: Notice = {
    kind: "live",
    id: row.provider_id,
    transaction: row.transaction_id,
    utr: row.utr,
    amount: 100,
  };
  const result = await verify(
    {
      state: "pending",
      id: notice.id,
      amount: 100,
      started: 0,
      recipient: config.recipient,
    },
    config.apiKey,
    notice,
    transport,
  );
  if (result.status !== "success") return false;
  const saved = await table()
    .update({ verified_at: new Date().toISOString() })
    .eq("provider_id", notice.id)
    .eq("transaction_id", notice.transaction)
    .eq("utr", notice.utr)
    .is("verified_at", null);
  return !saved.error;
}
