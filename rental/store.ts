import { db } from "../lib/db";
import { defaults, check, shop } from "./config";
import { State, Ticket, expire } from "./engine";
import { baseShop } from "./catalog";
// During a rolling deployment the V1 database may still be active. Keep
// enquiries in the existing staff-only inbox. Never accept an order there.
const inboxKind = "rental-v2-enquiry";
async function inbox() {
  const { data, error } = await db()
    .from("inbox")
    .select("custom_details")
    .eq("kind", inboxKind)
    .order("id", { ascending: false });
  if (error) throw Error("Inbox unavailable");
  return data.map((x) => x.custom_details as Ticket);
}
export async function readState() {
  const { data, error } = await db().rpc("rental_read");
  if (error?.code === "PGRST202" || error?.code === "42883") {
    const requests = await inbox();
    return {
      revision: -1,
      config: structuredClone(defaults),
      orders: [],
      expenses: [],
      requests,
      audit: [],
    } as State;
  }
  if (error || !data) {
    console.error("Rental database read", error?.code);
    throw Error("Database unavailable");
  }
  const state = data as State;
  state.config ??= structuredClone(defaults);
  if (!state.revision) {
    const stored = new Set(state.requests.map((t) => t.id));
    state.requests.push(...(await inbox()).filter((t) => !stored.has(t.id)));
  }
  expire(state, Date.now());
  return state;
}
export async function storefront() {
  try {
    const { data, error } = await db().rpc("rental_catalog");
    if (error) return baseShop;
    return shop(data || defaults, Date.now());
  } catch {
    return baseShop;
  }
}
export async function commit(
  s: State,
  actor: string,
  event: string,
  target: string,
) {
  const { revision, audit, ...payload } = s;
  if (revision === -1) {
    check(
      event === "ask" && actor === "customer",
      "The rental migration is pending. New orders and administrative changes are paused.",
    );
    const t = s.requests.find((x) => x.id === target)!;
    const { error } = await db().from("inbox").insert({
      kind: inboxKind,
      name: t.name,
      email: t.email,
      message: t.details,
      custom_details: t,
    });
    check(!error, "Could not save the enquiry. Contact us on Instagram.");
    return;
  }
  const { data, error } = await db().rpc("rental_commit", {
    expected: revision,
    payload,
    operator_id: actor,
    event_name: event,
    subject: target,
  });
  if (error) console.error("Rental transaction", error.code);
  check(
    data === true,
    "Availability or order data changed. Refresh and retry.",
  );
}
export async function logAction(user: string, event: string, subject: string) {
  const { error } = await db().rpc("rental_log", {
    operator_id: user,
    event_name: event,
    subject,
  });
  if (error) throw Error("Audit unavailable");
}
