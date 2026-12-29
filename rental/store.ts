import { checkoutAccess, staffTrial, launchReady, mailReady } from "./launch";
import { currentInstagram } from "../lib/site";
import { enabled } from "./gateway";
import { measure } from "./monitor";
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
export async function readState(mode = "full", ref = ""): Promise<State> {
  const started = performance.now();
  const { data, error } =
    mode === "full"
      ? await db().rpc("rental_read")
      : await db().rpc("rental_view", { mode, ref });
  measure("db." + mode, performance.now() - started, error ? 503 : 200);
  if (mode !== "full" && ["PGRST202", "42883"].includes(error?.code || ""))
    return readState("full");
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
  // Existing V2 JSON configurations predate the owner's opt-ins.
  state.config.settings.manualFallback ??= false;
  state.config.settings.gtaVerified ??= false;
  const website = state.config.website;
  website.instagram = currentInstagram(website.instagram);
  if (!state.revision && mode === "full") {
    const stored = new Set(state.requests.map((t) => t.id));
    state.requests.push(...(await inbox()).filter((t) => !stored.has(t.id)));
  }
  // Read-only projections omit the timeline. Expiry still applies to availability.
  for (const order of state.orders) order.history ??= [];
  expire(state, Date.now());
  return state;
}
// Keep only the public projection. A new configuration invalidates any pending read.
type PublicShop = ReturnType<typeof shop>;
let cached: { until: number; catalogue: PublicShop } | undefined;
let pending: Promise<PublicShop> | undefined;
let version = 0;
async function readCatalogue(current: number) {
  const started = performance.now();
  for (let attempt = 0; attempt < 2; attempt++) {
    const { data, error } = await db().rpc("rental_catalog");
    if (!error) {
      const catalogue = shop(data || defaults, Date.now());
      const allowed = await checkoutAccess();
      if (process.env.VERCEL_ENV === "production") {
        catalogue.settings.manualFallback = false;
        catalogue.products = catalogue.products.filter(p=>p.id==="PS5");
      }
      catalogue.automatic =
        allowed && mailReady() && enabled() && (await db().rpc("rental_gateway_ready")).data === true;
      if (!allowed || (process.env.VERCEL_ENV==="production" &&
        (!catalogue.automatic || !launchReady(data || defaults,Date.now())))) catalogue.settings.paused=true;
      if (!staffTrial() && current === version)
        cached = { until: Date.now() + 15000, catalogue };
      measure("catalog.miss", performance.now() - started);
      return catalogue;
    }
    if (attempt || error.code === "PGRST202" || error.code === "42883") break;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  measure("catalog.miss", performance.now() - started, 503);
  return baseShop;
}
export async function storefront() {
  if (staffTrial()) return readCatalogue(version).catch(()=>baseShop);
  if (cached && cached.until > Date.now()) {
    measure("catalog.hit", 0);
    return cached.catalogue;
  }
  if (!pending) {
    const current = version;
    pending = readCatalogue(current)
      .catch(() => baseShop)
      .finally(() => {
        if (current === version) pending = undefined;
      });
  }
  return pending;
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
  if (event === "configure" || event === "pause") {
    version++;
    pending = undefined;
    cached = undefined;
  }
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
