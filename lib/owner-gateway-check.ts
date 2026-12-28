import { db } from "./db";
import { famGatewayConfig } from "./famgateway-config";
import { productionSite } from "./site";
import { verify, type signedNotice } from "../rental/gateway";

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

export async function diagnostic(): Promise<Diagnostic | null> {
  const { data, error } = await table()
    .select(fields)
    .eq("singleton", true)
    .maybeSingle();
  if (error) throw Error("Diagnostic storage unavailable");
  return data;
}

// Called only after the webhook has authenticated the raw provider bytes.
// Never promote a browser return, a synthetic event or a lookup alone.
export async function receiveDiagnostic(
  event: Notice,
  transport?: typeof fetch,
) {
  if (event.amount !== 100) return false;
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
