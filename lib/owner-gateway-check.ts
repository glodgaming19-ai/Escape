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

// Only fixed labels, categories and clock readings may reach the Owner page.
// Never include raw environment strings, provider responses or order details.
export function activationReport(
  role: string | undefined,
  env = process.env,
  now = Date.now(),
) {
  const config = famGatewayConfig(env);
  const until = Date.parse(env.FAMGATEWAY_DIAGNOSTIC_UNTIL || "");
  function closed(value: string | undefined) {
    if (value === "false") return null;
    if (!value) return "Missing. Set exactly false in Production.";
    if (value.trim() === "false") return "Remove whitespace around false.";
    return "Must be exactly false in Production.";
  }
  const checks = {
    "Owner session": role === "owner" ? null : "Owner required.",
    VERCEL_ENV: env.VERCEL_ENV === "production" ? null : "Production required.",
    SITE_URL:
      config.origin === productionSite
        ? null
        : !env.SITE_URL?.trim()
          ? "Missing."
          : !config.origin
            ? "Use a bare HTTPS origin without credentials, path, query or fragment."
            : "Wrong origin. Use https://www.glodcore.in.",
    FAMGATEWAY_API_KEY: config.apiKey ? null : "Missing or blank.",
    ESCAPE_UPI_ID: config.receivingIdValid
      ? null
      : config.recipient
        ? "Invalid UPI address format."
        : "Missing or blank.",
    FAMGATEWAY_LIVE_ENABLED: config.liveEnabled
      ? null
      : env.FAMGATEWAY_LIVE_ENABLED?.trim()
        ? "Live gateway switch is not true."
        : "Missing or blank.",
    RENTAL_BOOKINGS_ENABLED: closed(env.RENTAL_BOOKINGS_ENABLED),
    RENTAL_FAMGATEWAY_ENABLED: closed(env.RENTAL_FAMGATEWAY_ENABLED),
    FAMGATEWAY_DIAGNOSTIC_UNTIL: !env.FAMGATEWAY_DIAGNOSTIC_UNTIL
      ? "Missing."
      : !Number.isFinite(until)
        ? "Invalid timestamp. Use ISO UTC."
        : until <= now
          ? "Expired on this deployment."
          : until - now > 3600000
            ? "More than one hour ahead."
            : null,
  };
  return {
    checks,
    allowed:
      config.configured &&
      Object.values(checks).every((reason) => reason === null),
    serverUTC: new Date(now).toISOString(),
    expiresUTC: Number.isFinite(until) ? new Date(until).toISOString() : null,
  };
}

export function armed(
  role: string | undefined,
  env = process.env,
  now = Date.now(),
) {
  return activationReport(role, env, now).allowed;
}

export async function diagnostic(): Promise<Diagnostic | null> {
  const { data, error } = await table()
    .select(fields)
    .eq("singleton", true)
    .maybeSingle();
  if (error) throw Error("Diagnostic storage unavailable");
  return data;
}

export class DiagnosticFailure extends Error {
  constructor(
    public status: number,
    code:
      | "locked"
      | "claimed"
      | "storage"
      | "expired"
      | "save"
      | "validation"
      | "provider",
  ) {
    super(code);
  }
}

// No retry, even on timeout. The database singleton is claimed before the provider POST.
export async function startDiagnostic(user: { id: string; role: string }) {
  if (!armed(user.role)) throw new DiagnosticFailure(409, "locked");
  const { error } = await table().insert({ requested_by: user.id });
  if (error?.code === "23505") throw new DiagnosticFailure(409, "claimed");
  if (error) throw new DiagnosticFailure(503, "storage");
  if (!armed(user.role)) throw new DiagnosticFailure(409, "expired");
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
  if (saved.error || !saved.data) throw new DiagnosticFailure(503, "save");
  if (result.state !== "pending" || !result.id || !result.deadline)
    throw new DiagnosticFailure(502, result.id ? "validation" : "provider");
  if (
    saved.data.provider_id !== result.id ||
    saved.data.deadline !== result.deadline
  )
    throw new DiagnosticFailure(503, "save");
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
