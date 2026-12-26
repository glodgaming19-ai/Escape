import { type Offer, type Slideshow } from "./slideshow";
import { unstable_cache } from "next/cache";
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
import { permittedDatabase } from "./deployment";
const hosted = () =>
  Boolean(
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    permittedDatabase(process.env.SUPABASE_URL, process.env.VERCEL_ENV),
  );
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
    {
      auth,
      global: {
        fetch: (input, init) =>
          fetch(input, {
            ...init,
            signal: init?.signal
              ? AbortSignal.any([init.signal, AbortSignal.timeout(12000)])
              : AbortSignal.timeout(12000),
          }),
      },
    },
  );
}
async function readPublicContent() {
  const client = db();
  const [p, c] = await Promise.all([
    client.from("gaming_packages").select("*").order("minutes"),
    client.from("website_settings").select("value").eq("id", 1).single(),
  ]);
  if (p.error || c.error) throw Error("Public content is unavailable.");
  return { p, c };
}
const readCachedPublicContent = unstable_cache(
  readPublicContent,
  ["arena-public-catalog"],
  {
    tags: ["arena-public-catalog"],
    revalidate: 30,
  },
);
export async function content() {
  const defaults = {
    plans,
    settings,
    offers: offers as Offer[],
    events,
    faq,
    slideshow: undefined as Slideshow | undefined,
  };
  if (!configured()) return { ...defaults, online: false };
  const result = await (
    localMode() ? readPublicContent() : readCachedPublicContent()
  ).catch(() => null);
  if (!result) return { ...defaults, online: false };
  const { p, c } = result;
  const value = c.data.value;
  return {
    ...defaults,
    ...value,
    settings: { ...settings, ...value.settings },
    offers:
      !value.slideshow &&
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
