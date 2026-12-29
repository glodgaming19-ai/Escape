import { currentInstagram } from "../lib/site";
import { z } from "zod";
import {
  ps5,
  website,
  controls,
  policies,
  launchSlides,
  split,
  day,
  dateKey,
  ist,
  active,
  Shop,
} from "./catalog";
const short = z.string().trim().max(160),
  name = short.min(1),
  note = z.string().trim().max(4000),
  key = z.string().regex(/^[A-Za-z0-9_-]{1,50}$/),
  date = z.string().date(),
  flag = z.boolean(),
  number = z.number().int().nonnegative().max(100000000),
  positive = number.min(1);
const image = z
  .string()
  .max(500)
  .regex(/^\/(?!\/)[\w./-]+$/);
const plan = z.object({ name, price: positive });
const product = z.object({
  id: key,
  name,
  description: note,
  specs: note,
  kit: name,
  images: note.refine(
    (x) =>
      split(x).length > 0 && split(x).every((y) => image.safeParse(y).success),
  ),
  deposit: number,
  conditions: note,
  approved: flag,
  plans: z.array(plan).length(7),
});
const supplier = z.object({
  id: key,
  name,
  contact: name,
  agreement: note,
  liability: note,
  from: date,
  until: date,
  deadline: z.string().datetime({ offset: true }),
  cost: number,
  permission: flag,
  paid: flag,
  notes: note,
});
const unit = z.object({
  id: key,
  kind: key,
  supplier: short,
  authorised: flag,
  condition: note,
  state: z.enum([
    "Ready",
    "Inspection",
    "Maintenance",
    "Emergency block",
    "Retired",
  ]),
  blockStart: z.union([date, z.literal("")]),
  blockEnd: z.union([date, z.literal("")]),
});
const coupon = z.object({
  code: key,
  product: short,
  from: date,
  until: date,
  minimum: positive.max(7),
  limit: positive,
  percent: number.max(100),
  amount: number,
  cap: number,
  enabled: flag,
});
const times = name.refine(
  (x) =>
    split(x).length > 0 &&
    split(x).every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)),
);
const slide = z.object({
  id: key,
  title: name,
  copy: note,
  cta: name,
  url: z
    .string()
    .regex(/^\/[a-zA-Z0-9?&=/_#-]*$/)
    .refine((x) => !x.startsWith("//")),
  image,
  mobile: image,
  position: number,
  from: date,
  until: date,
  enabled: flag,
  rightsVerified: flag,
});
export const configSchema = z.object({
  products: z.array(product),
  suppliers: z.array(supplier),
  inventory: z.array(unit),
  coupons: z.array(coupon),
  areas: z.array(
    z.object({
      pin: z.string().regex(/^[1-9]\d{5}$/),
      locality: name,
      enabled: flag,
      distanceKm: z.number().nonnegative().max(999),
    }),
  ),
  addons: z.array(
    z.object({
      id: key,
      name,
      kind: key,
      price: number,
      cost: number,
      approved: flag,
      enabled: flag,
    }),
  ),
  settings: z.object({
    manualFallback: flag.default(false),
    gtaVerified: flag.default(false),
    opens: date,
    closes: date,
    earliest: date,
    latestReturn: date,
    maxDays: positive.max(7),
    handoverTimes: times,
    collectionTimes: times,
    bufferMinutes: number.max(10080),
    holdMinutes: positive.max(1440),
    deliveryEnabled: flag,
    radiusKm: number,
    restrictions: note,
    paymentInstructions: note,
    refundTimeline: note,
    policiesApproved: flag,
    paused: flag,
    maintenance: flag,
  }),
  website: z.object({
    headline: name,
    intro: note,
    hero: image,
    mobileHero: image,
    instagram: z.string().regex(/^[a-zA-Z0-9_.]{1,35}$/),
    contact: note,
    announcement: note,
    campaign: name,
    faq: z.array(z.object({ question: name, answer: note })),
  }),
  slides: z.array(slide),
  policies: z.array(note.min(20)).length(6),
  version: name,
});
export type Config = z.infer<typeof configSchema> & {
  privateOffer?: {title:string; digest:string; emailHash:string; until:number; prior:string; order?:string}
};
export const defaults: Config = {
  products: [ps5],
  website,
  settings: controls,
  slides: launchSlides,
  policies,
  version: "1",
  suppliers: [],
  inventory: [],
  areas: [],
  coupons: [],
  addons: [
    {
      id: "extra",
      kind: "CONTROLLER",
      name: "Extra DualSense controller",
      price: 25000,
      cost: 0,
      approved: false,
      enabled: false,
    },
  ],
};
export function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new RentalError(msg);
}
export class RentalError extends Error {}
export function validate(c: Config) {
  const s = c.settings;
  check(
    s.opens <= s.closes &&
      s.earliest < s.latestReturn &&
      ist(s.latestReturn) - ist(s.earliest) <= 366 * 86400000,
    "Check campaign and rental dates. Use a rental window up to one year.",
  );
  check(
    split(s.handoverTimes).some((t) => split(s.collectionTimes).includes(t)),
    "At least one collection time must match a handover time.",
  );
  for (const items of [
    c.products,
    c.suppliers,
    c.inventory,
    c.addons,
    c.slides,
  ])
    check(
      new Set(items.map((i) => i.id)).size === items.length,
      "Use unique IDs within each list.",
    );
  for (const a of c.addons)
    check(
      !a.enabled || (a.approved && a.price >= a.cost),
      "Profit Guard • Approve supplier cost and cover the daily cost before enabling an add-on.",
    );
  for (const v of c.slides) check(v.from <= v.until, "Check campaign dates.");
  for (const p of c.products) {
    check(
      p.plans.every((plan, i) => plan.price <= (i + 1) * 100000),
      "Each plan must stay within the approved ₹1,000 per rental day.",
    );
    if (p.id === "PS5" && s.gtaVerified) {
      check(
        ["PS5", "CONTROLLER", "GTA6"].every((k) => split(p.kit).includes(k)),
        "A verified PS5 bundle must reserve a PS5, CONTROLLER and GTA6 unit together.",
      );
    }
    check(split(p.kit).length > 0, "Specify inventory kinds for each product.");
    check(
      !p.approved || !p.deposit || !!s.refundTimeline,
      "Disclose a refund timeline before requiring a deposit.",
    );
  }
  for (const i of c.inventory) {
    check(
      !i.supplier || c.suppliers.some((v) => v.id === i.supplier),
      "Unknown supplier for " + i.id,
    );
    check(
      (!i.blockStart && !i.blockEnd) ||
        (i.blockStart && i.blockEnd >= i.blockStart),
      "Complete both dates for a maintenance block.",
    );
  }
  for (const v of c.suppliers)
    check(
      v.from <= v.until && ist(v.from) < Date.parse(v.deadline),
      "Check supplier dates.",
    );
  check(
    new Set(c.coupons.map((x) => x.code.toUpperCase())).size ===
      c.coupons.length,
    "Coupon codes must be unique.",
  );
  for (const v of c.coupons)
    check(
      v.from <= v.until && !!v.percent !== !!v.amount,
      "Choose a valid coupon period and either a percentage or a fixed amount.",
    );
}
// A generic game unit must never be substituted for the licensed title.
export function verifiedKit(c: Config, now: number) {
  const kit = split(
    c.products.find((p) => p.id === "PS5" && p.approved)?.kit || "",
  );
  const s = c.settings;
  if (
    !s.gtaVerified ||
    !["PS5", "CONTROLLER", "GTA6"].every((k) => kit.includes(k))
  )
    return false;
  // Require a common future day of coverage, including inspection time.
  for (let d = ist(s.earliest); d < ist(s.latestReturn); d += day) {
    for (const time of split(s.handoverTimes)) {
      if (!split(s.collectionTimes).includes(time)) continue;
      const start = ist(dateKey(d), time);
      const until = start + day + s.bufferMinutes * 60000;
      if (
        start > now &&
        kit.every(
          (kind) =>
            c.inventory.filter(
              (u) => u.kind === kind && permitted(c, u, start, until),
            ).length >= kit.filter((k) => k === kind).length,
        )
      )
        return true;
    }
  }
  return false;
}
export function bundle(p: Config["products"][number]) {
  return {
    ...p,
    name: "PS5 + GTA VI Rental Bundle",
    specs:
      "PlayStation 5 · One DualSense controller · GTA VI access · HDMI and power cables",
    conditions:
      "GTA VI access is included for the rental period. Age restrictions apply. " +
      p.conditions.replace(ps5.conditions, ""),
  };
}
export function shop(c: Config, now: number): Shop {
  const verified = verifiedKit(c, now);
  const { paymentInstructions, ...settings } = c.settings;
  return {
    settings: { ...settings, gtaVerified: verified },
    version: c.version,
    website: { ...c.website, instagram: currentInstagram(c.website.instagram) },
    policies: c.policies,
    products: c.products
      .filter((p) => p.approved)
      .map((p) => (p.id === "PS5" && verified ? bundle(p) : p)),
    online: true,
    slides: c.slides
      .filter(
        (v) =>
          v.enabled &&
          active(v.from, v.until, now) &&
          (v.id !== "4" || (verified && v.rightsVerified)),
      )
      .map((v) => {
        const updated = launchSlides.find((x) => x.id === v.id);
        const old = [
          "",
          "",
          "NEW YEAR. NEW ESCAPE.",
          "YOU BOOK. WE DELIVER.",
          "",
          "SEVEN DAYS. UNLIMITED POSSIBILITIES.",
          "UPGRADE YOUR EXPERIENCE.",
        ];
        return updated &&
          v.title === old[Number(v.id)] &&
          v.image === "/promo" + v.id + ".webp"
          ? {
              ...v,
              title: updated.title,
              copy: updated.copy,
              image: updated.image,
              mobile: updated.mobile,
            }
          : v;
      })
      .sort((a, b) => a.position - b.position),
    addons: c.addons
      .filter(
        (a) =>
          a.enabled &&
          a.approved &&
          a.cost <= a.price &&
          c.inventory.some(
            (i) =>
              i.kind === a.kind &&
              i.authorised &&
              i.state === "Ready" &&
              (!i.supplier ||
                c.suppliers.some((s) => s.id === i.supplier && s.permission)),
          ),
      )
      .map(({ cost, ...a }) => ({
        ...a,
        quantity: Math.min(
          10,
          c.inventory.filter(
            (i) =>
              i.kind === a.kind &&
              i.authorised &&
              i.state === "Ready" &&
              (!i.supplier ||
                c.suppliers.some((s) => s.id === i.supplier && s.permission)),
          ).length,
        ),
      })),
  };
}

export function permitted(
  c: Config,
  u: Config["inventory"][number],
  start: number,
  end: number,
) {
  if (
    !u.authorised ||
    u.state !== "Ready" ||
    (u.blockStart && ist(u.blockStart) < end && ist(u.blockEnd) + day > start)
  )
    return false;
  if (!u.supplier) return true;
  const sp = c.suppliers.find((x) => x.id === u.supplier);
  return (
    sp?.permission &&
    ist(sp.from) <= start &&
    end <= Math.min(ist(sp.until) + day, Date.parse(sp.deadline))
  );
}
