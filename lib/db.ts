import { createClient } from "@supabase/supabase-js";
import {
  plans,
  settings,
  offers,
  events,
  faq,
  longOffer,
  type Plan,
} from "./content";
import { localFetch } from "./local-data";
const hosted = () =>
  Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
export const localMode = () =>
  process.env.NODE_ENV === "development" &&
  !process.env.SUPABASE_URL &&
  !process.env.SUPABASE_SERVICE_ROLE_KEY;
export const configured = () => hosted() || localMode();
export function db() {
  if (!configured()) throw new Error("Booking database is not configured.");
  const auth = { persistSession: false, autoRefreshToken: false };
  if (localMode())
    return createClient("https://escape-local.invalid", "local-development", {
      auth,
      global: { fetch: localFetch },
    });
  return createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth },
  );
}
export async function content() {
  const defaults = { plans, settings, offers, events, faq };
  if (!configured()) return { ...defaults, online: false };
  const client = db();
  const [p, c] = await Promise.all([
    client.from("gaming_packages").select("*").order("minutes"),
    client.from("website_settings").select("value").eq("id", 1).single(),
  ]);
  if (p.error || c.error) return { ...defaults, online: false };
  const value = c.data.value;
  return {
    ...defaults,
    ...value,
    settings: { ...settings, ...value.settings },
    offers:
      value.offers &&
      !value.offers.some(
        (offer: typeof longOffer) => offer.href === longOffer.href,
      )
        ? [longOffer, ...value.offers]
        : (value.offers ?? offers),
    plans: p.data as Plan[],
    online: true,
  } as typeof defaults & { online: boolean };
}
