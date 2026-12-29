import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import {
  Config,
  check,
  configSchema,
  validate,
  shop,
  permitted,
  bundle,
} from "./config";
import {
  supportTopics,
  publicTopics,
  feedbackAreas,
  stages,
  ended,
  split,
  dateKey,
  day,
  ist,
  active,
  stamp,
  money,
} from "./catalog";
import { balance, charge, Payment, Price } from "./ledger";
const key = z.string().trim().min(1).max(100),
  text = z.string().trim().max(1200),
  paise = z.number().int().nonnegative().max(100000000);
const selection = z.object({
  product: key,
  days: z.number().int().min(1).max(7),
  addons: z
    .array(z.object({ id: key, count: z.number().int().min(1).max(10) }))
    .max(20)
    .default([]),
  coupon: z.string().trim().max(50).default(""),
});
const customer = z.object({
  name: key,
  phone: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/),
  email: z.string().trim().email().max(200).toLowerCase(),
  locality: key,
  pin: z.string().regex(/^[1-9]\d{5}$/),
  address: text.min(6),
  instagram: text.optional(),
  instructions: text.optional(),
});
const booking = selection.extend({
  customer,
  monitor: z.boolean().default(false),
  gamesRequested: z.string().trim().max(300).default(""),
  requestKey: z.string().uuid().optional(),
  start: z.number().int().positive(),
  adult: z.literal(true),
  accepted: z.literal(true),
  version: key,
  expected: paise,
});
export type Order = Price & {
  gateway?: import("./gateway").Attempt;
  requestHash?: string;
  fingerprint?: string;
  id: string;
  created: number;
  secret: string;
  pass: string;
  customer: z.infer<typeof customer>;
  product: string;
  title: string;
  plan: string;
  days: number;
  items: string[];
  kinds: string[];
  units: string[];
  coupon: string;
  start: number;
  end: number;
  blockedUntil: number;
  expires: number;
  status: string;
  emailVerified?: boolean;
  verified: boolean;
  flagged: boolean;
  agreement: {
    version: string;
    at: number;
    policies: string[];
    conditions: string;
    refundTimeline: string;
  };
  payments: Payment[];
  history: { event: string; at: number }[];
  notes: string;
  driver: string;
  route: string;
  checks: { type: string; at: number; details: string; photos: string[] }[];
  invoice: string;
  additionalTitles: string[];
  dailyExtras: number;
};
export type Ticket = {
  id: string;
  order: string;
  created: number;
  name: string;
  email: string;
  topic: string;
  rating?: number;
  area?: string;
  details: string;
  status: string;
  days: number;
  amount: number;
  response: string;
  thread?: { at: number; from: "Escape" | "Customer"; message: string }[];
  secret: string;
  kind: string;
};
export type State = {
  gatewayStatus?: { configured: boolean; enabled: boolean };
  revision: number;
  config: Config;
  orders: Order[];
  requests: Ticket[];
  expenses: {
    id: string;
    created: number;
    category: string;
    order: string;
    amount: number;
    description: string;
  }[];
  audit: {
    actor: string;
    activity: string;
    target: string;
    created_at: string;
  }[];
};
export const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const random = () => randomBytes(24).toString("base64url");
const ref = (now: number, prefix = "RNT") =>
  "ESC-" +
  prefix +
  "-" +
  dateKey(now).replaceAll("-", "") +
  "-" +
  randomBytes(4).toString("hex").toUpperCase();
const history = (o: Order, event: string, at: number) =>
  o.history.push({ event, at });
function move(o: Order, status: string, at: number) {
  o.status = status;
  history(o, status, at);
}
export function expire(s: Pick<State, "orders">, now: number) {
  for (const o of s.orders)
    if (
      o.expires &&
      o.expires <= now &&
      stages.indexOf(o.status) >= 0 &&
      stages.indexOf(o.status) < 2
    ) {
      if (o.gateway?.state === "pending") {
        o.gateway.state = "expired";
        delete o.gateway.intent;
      } else if (o.gateway?.state === "creating") o.gateway.state = "unknown";
      move(o, "Expired", now);
    }
}
export function area(c: Config, q: string, pin?: string) {
  const v = q.trim().toLowerCase(),
    s = c.settings;
  return (
    s.deliveryEnabled &&
    c.areas.some(
      (a) =>
        a.enabled &&
        (!s.radiusKm || a.distanceKm <= s.radiusKm) &&
        (pin
          ? a.pin === pin && a.locality.toLowerCase() === v
          : a.pin === v || a.locality.toLowerCase() === v),
    )
  );
}
export function reservationStatus(c: Config, now: number, automatic = false) {
  const s = c.settings;
  if (s.maintenance || s.paused || !s.deliveryEnabled || !s.policiesApproved)
    return "Reservations are paused. Contact Escape for reopening information.";
  if (!automatic && !s.manualFallback)
    return "Online checkout is unavailable. No payment has been taken. Please retry later or contact Escape.";
  if (!active(s.opens, s.closes, now))
    return now < ist(s.opens)
      ? "Requests open " + s.opens + "."
      : "This campaign has ended.";
  return "";
}
function gate(c: Config, now: number, automatic: boolean) {
  const reason = reservationStatus(c, now, automatic);
  check(!reason, reason);
}
const occupied = (o: Order) =>
  !ended.includes(o.status) && o.status !== "Inspected";
export function allocate(
  s: State,
  kinds: string[],
  start: number,
  end: number,
  now: number,
  except = "",
  fixed: string[] = [],
) {
  const units: string[] = [],
    cfg = s.config.settings;
  if (
    !Number.isFinite(start) ||
    start < ist(cfg.earliest) ||
    end >= ist(cfg.latestReturn) + day
  )
    return null;
  const until = end + cfg.bufferMinutes * 60000;
  for (const [index, kind] of kinds.entries()) {
    const u = s.config.inventory.find(
      (u) =>
        u.kind === kind &&
        (!fixed[index] || fixed[index] === u.id) &&
        !units.includes(u.id) &&
        permitted(s.config, u, start, until) &&
        !s.orders.some(
          (o) =>
            o.id !== except &&
            occupied(o) &&
            o.units.includes(u.id) &&
            ((o.start < until && o.blockedUntil > start) ||
              (o.end <= now && stages.indexOf(o.status) >= 7)),
        ),
    );
    if (!u) return null;
    units.push(u.id);
  }
  return units;
}
function price(s: State, input: z.infer<typeof selection>, now: number) {
  const c = s.config,
    p = c.products.find((x) => x.id === input.product && x.approved),
    days = input.days;
  check(p && days <= c.settings.maxDays, "Choose an available rental plan.");
  const item = p.id === "PS5" && c.settings.gtaVerified ? bundle(p) : p;
  const plan = p.plans[days - 1],
    kinds = split(p.kit),
    items = [item.specs];
  check(plan.price <= days * 100000, "This plan needs a pricing review.");
  let extras = 0,
    discount = 0;
  check(
    new Set(input.addons.map((x) => x.id)).size === input.addons.length,
    "Duplicate add-on.",
  );
  for (const v of input.addons) {
    const a = c.addons.find(
      (x) => x.id === v.id && x.approved && x.enabled && x.price >= x.cost,
    );
    check(a, "This add-on is unavailable.");
    extras += a.price * v.count * days;
    kinds.push(...Array(v.count).fill(a.kind));
    items.push(v.count + " × " + a.name);
  }
  const coupon = input.coupon.toUpperCase();
  if (coupon) {
    const f = c.coupons.find(
      (x) =>
        x.enabled &&
        x.code.toUpperCase() === coupon &&
        active(x.from, x.until, now) &&
        days >= x.minimum &&
        (!x.product || x.product === p.id),
    );
    check(
      f &&
        s.orders.filter(
          (o) =>
            o.coupon === coupon &&
            (!ended.includes(o.status) || o.status === "Completed"),
        ).length < f.limit,
      "Coupon unavailable for this rental.",
    );
    discount = Math.min(
      f.cap || plan.price,
      plan.price,
      f.amount || Math.floor((plan.price * f.percent) / 100),
    );
  }
  return {
    product: p.id,
    title: item.name,
    plan: plan.name,
    items,
    kinds,
    days,
    base: plan.price,
    extras,
    discount,
    games: 0,
    deposit: p.deposit,
    coupon,
    dailyExtras: extras / days,
  };
}
function validTime(c: Config, start: number) {
  return split(c.settings.handoverTimes).some(
    (t) =>
      ist(dateKey(start), t) === start &&
      split(c.settings.collectionTimes).includes(t),
  );
}
export function calendar(
  s: State,
  data: unknown,
  now: number,
  automatic = false,
) {
  const input = selection.parse(data),
    quote = price(s, input, now),
    cfg = s.config.settings;
  const dates = [];
  const extras: Record<number, Record<string, number>> = {};
  const stock = shop(s.config, now).addons;
  const kit = split(s.config.products.find((p) => p.id === input.product)!.kit);
  const reasons = new Set<string>();
  const handovers = [...new Set(split(cfg.handoverTimes))].filter((t) =>
    split(cfg.collectionTimes).includes(t),
  );
  if (!handovers.length)
    reasons.add("Delivery and collection schedules have no matching times.");
  for (let d = ist(cfg.earliest); d <= ist(cfg.latestReturn); d += day) {
    const date = dateKey(d),
      times: number[] = [];
    let reserved = false,
      temporary = false,
      maintenance = false;
    const outside =
      d + input.days * day > ist(cfg.latestReturn) || d + day <= now;
    if (!outside)
      for (const t of handovers) {
        const start = ist(date, t),
          end = start + day * input.days;
        if (start <= now || (automatic && start < now + 11 * 60000)) continue;
        const assigned = allocate(s, quote.kinds, start, end, now);
        if (assigned) {
          times.push(start);
          extras[start] = {};
          for (const a of stock) {
            let count = 0;

            while (
              count < a.quantity &&
              allocate(
                s,
                [...kit, ...Array(count + 1).fill(a.kind)],
                start,
                end,
                now,
              )
            )
              count++;
            extras[start][a.id] = count;
          }
        } else if (
          allocate({ ...s, orders: [] }, quote.kinds, start, end, now)
        ) {
          reserved = true;
          if (!temporary)
            temporary = !!allocate(
              {
                ...s,
                orders: s.orders.filter(
                  (o) => !o.expires || !stages.slice(0, 2).includes(o.status),
                ),
              },
              quote.kinds,
              start,
              end,
              now,
            );
          reasons.add(
            "Existing reservations or overdue equipment block this slot.",
          );
        } else {
          for (const kind of new Set(quote.kinds)) {
            const units = s.config.inventory.filter((u) => u.kind === kind);
            if (
              units.some(
                (u) =>
                  u.state === "Maintenance" ||
                  (u.blockStart &&
                    ist(u.blockStart) < end + cfg.bufferMinutes * 60000 &&
                    ist(u.blockEnd) + day > start),
              )
            )
              maintenance = true;
            const ready = units.filter(
              (u) => u.authorised && u.state === "Ready",
            );
            const needed = quote.kinds.filter((k) => k === kind).length;
            if (units.length < needed) reasons.add(kind + " • missing units");
            else if (ready.length < needed)
              reasons.add(kind + " • authorisation or maintenance");
            else if (
              ready.filter((u) =>
                permitted(s.config, u, start, end + cfg.bufferMinutes * 60000),
              ).length < needed
            ) {
              const through = end + cfg.bufferMinutes * 60000;
              for (const unit of ready) {
                if (
                  unit.blockStart &&
                  ist(unit.blockStart) < through &&
                  ist(unit.blockEnd) + day > start
                )
                  reasons.add(kind + " • blocked for maintenance");
                if (!unit.supplier) continue;
                const source = s.config.suppliers.find(
                  (v) => v.id === unit.supplier,
                );
                if (!source?.permission)
                  reasons.add(kind + " • supplier permission missing");
                else if (ist(source.from) > start)
                  reasons.add(kind + " • supplier window starts later");
                else if (
                  Math.min(
                    ist(source.until) + day,
                    Date.parse(source.deadline),
                  ) < through
                )
                  reasons.add(
                    kind + " • supplier deadline before return plus inspection",
                  );
              }
            }
          }
        }
      }
    dates.push({
      date,
      times,
      reserved: reserved && !times.length,
      status: times.length
        ? "Available"
        : outside || !handovers.some((t) => ist(date, t) > now)
          ? "Outside rental period"
          : temporary
            ? "Temporarily reserved"
            : reserved
              ? "Fully booked"
              : maintenance
                ? "Maintenance"
                : "Unavailable",
      outside: outside || !handovers.some((t) => ist(date, t) > now),
    });
  }
  const { kinds, ...safe } = quote;
  const any = dates.some((d) => d.times.length);
  const possible = dates.some(
    (d) => !d.outside && handovers.some((t) => ist(d.date, t) > now),
  );
  const reason = any
    ? ""
    : !handovers.length
      ? "No matching delivery and collection times are configured."
      : !possible
        ? "This duration no longer fits the rental window. Choose a shorter plan or contact Escape."
        : dates.some((d) => d.reserved)
          ? "The remaining complete kits are reserved for these dates."
          : "No authorised kit covers the full rental and inspection period.";
  const closed =
    reservationStatus(s.config, now, automatic) ||
    (input.product === "PS5" &&
    !(
      cfg.gtaVerified &&
      ["PS5", "CONTROLLER", "GTA6"].every((k) => kit.includes(k))
    )
      ? "Bundle permissions are pending."
      : "");
  return {
    closed,
    dates,
    quote: safe,
    extras,
    reason,
    diagnostics: [...reasons],
    waitlist: possible && !any && s.revision >= 0 && !closed,
  };
}

export function replay(s: State, data: unknown) {
  const input = booking.parse(data);
  if (!input.requestKey) return;
  const order = s.orders.find((o) => o.requestHash === hash(input.requestKey!));
  if (!order) return;
  check(
    order.fingerprint === hash(JSON.stringify(input)),
    "This submission changed. Review your order again.",
  );
  return { id: order.id, token: hash("rental:" + input.requestKey) };
}

export function createOrder(
  s: State,
  data: unknown,
  now: number,
  automatic = false,
) {
  const input = booking.parse(data),
    { customer: c, start } = input,
    cfg = s.config.settings;
  const previous = replay(s, input);
  if (previous) return previous;
  gate(s.config, now, automatic);
  check(
    !s.orders.some(
      (o) =>
        o.product !== "PRIVATE_TEST" && o.gateway &&
        ["unknown", "creating", "review"].includes(o.gateway.state) &&
        (o.customer.email === c.email || o.customer.phone === c.phone) &&
        o.start < start + day * input.days &&
        o.end > start,
    ),
    "An earlier payment needs review. Contact Escape before retrying.",
  );
  check(
    input.version === s.config.version,
    "Terms have changed. Refresh and review them again.",
  );
  check(
    area(s.config, c.locality, c.pin),
    "This locality and PIN combination needs a delivery enquiry.",
  );
  const q = price(s, input, now),
    end = start + day * q.days;
  check(
    charge(q) + q.deposit === input.expected,
    "Price changed. Refresh and review the quote.",
  );
  check(
    start > now && validTime(s.config, start),
    "Choose a valid future handover time.",
  );
  if (q.product === "PS5")
    check(
      cfg.gtaVerified &&
        ["PS5", "CONTROLLER", "GTA6"].every((k) => q.kinds.includes(k)),
      "Bundle permissions are pending.",
    );
  const units = allocate(s, q.kinds, start, end, now);
  check(units, "This kit is no longer available for the entire rental.");
  const same = s.orders.filter(
    (o) =>
      o.product !== "PRIVATE_TEST" && !ended.includes(o.status) &&
      (o.customer.phone === c.phone || o.customer.email === c.email),
  );
  check(
    !same.some((o) => o.start < end && o.end > start),
    "You already have a request for these dates.",
  );
  const token = input.requestKey
      ? hash("rental:" + input.requestKey)
      : random(),
    o: Order = {
      ...(input.requestKey && {
        requestHash: hash(input.requestKey),
        fingerprint: hash(JSON.stringify(input)),
      }),
      ...q,
      id: ref(now, q.product==="PRIVATE_TEST" ? "TEST" : "RNT"),
      created: now,
      secret: hash(token),
      pass: random(),
      customer: c,
      units,
      start,
      end,
      blockedUntil: end + cfg.bufferMinutes * 60000,
      expires: Math.min(start, now + cfg.holdMinutes * 60000),
      verified: false,
      flagged: same.length > 0,
      status: stages[0],
      agreement: {
        version: s.config.version,
        at: now,
        policies: s.config.policies,
        conditions: shop(s.config, now).products.find(
          (x) => x.id === q.product,
        )!.conditions,
        refundTimeline: cfg.refundTimeline,
      },
      payments: [],
      history: [],
      notes: "",
      driver: "",
      route: "",
      checks: [],
      invoice: "",
      additionalTitles: [],
    };
  history(o, o.status, now);
  s.orders.unshift(o);
  for (const details of [
    input.monitor ? "Gaming monitor" : "",
    input.gamesRequested && "Games • " + input.gamesRequested,
  ]) {
    if (details)
      enquiry(s, { id: o.id, token, topic: "Game or accessory", details }, now);
  }
  return { id: o.id, token };
}
export function privateOrder(s: State, d: { id?: string; token?: string }) {
  const o = s.orders.find(
    (x) => x.id === d.id && x.secret === hash(String(d.token)),
  );
  check(o, "Check the reference and private access key.");
  return o;
}
export function tracking(s: State, o: Order) {
  const {
    secret,
    requestHash,
    fingerprint,
    gateway,
    customer,
    verified,
    flagged,
    notes,
    driver,
    route,
    checks,
    units,
    kinds,
    pass,
    payments,
    ...out
  } = o;
  return {
    ...out,
    gateway: gateway && {
      state: gateway.state,
      deadline: gateway.deadline,
      amount: gateway.amount,
    },
    payments: payments.map(
      ({ method, type, amount, at, verified, evidence, settledAmount }) => ({
        settledAmount,
        method,
        type,
        amount,
        at,
        verified,
        evidence: type === "Deduction" ? evidence : "",
      }),
    ),
    locality: customer.locality,
    pass: o.status === "Out for Delivery" && balance(o).paid ? pass : "",
    instructions:
      stages.indexOf(o.status) >= 2 && stages.indexOf(o.status) < 7
        ? s.config.settings.paymentInstructions
        : "",
    requests: s.requests
      .filter((x) => x.order === o.id)
      .map(({ secret, email, name, ...v }) => v),
  };
}
function extension(s: State, o: Order, n: number, now: number) {
  check(
    n >= 1 &&
      o.end > now &&
      o.days + n <= s.config.settings.maxDays &&
      stages.indexOf(o.status) >= 2 &&
      stages.indexOf(o.status) <= 10,
    "Extension is outside this plan or order status.",
  );
  const p = s.config.products.find((p) => p.id === o.product && p.approved),
    end = o.end + day * n;
  check(
    p && allocate(s, o.kinds, o.start, end, now, o.id, o.units),
    "Equipment or supplier window unavailable for this extension.",
  );
  return {
    end,
    amount:
      Math.max(0, p.plans[o.days + n - 1].price - o.base) + n * o.dailyExtras,
  };
}
export function enquiry(s: State, data: unknown, now: number) {
  const q = z
    .object({
      topic: z.enum(supportTopics as [string, ...string[]]),
      details: text.min(3),
      name: key.optional(),
      email: z.string().email().max(200).optional(),
      id: key.optional(),
      token: key.optional(),
      days: z.number().int().min(1).max(7).optional(),
    })
    .parse(data);
  const feedback =
    q.topic === "Feedback"
      ? z
          .object({
            rating: z.number().int().min(1).max(5),
            area: z.enum(feedbackAreas as [string, ...string[]]),
          })
          .parse(data)
      : {};
  if (q.topic === "Waitlist") {
    const w = z
      .object({
        product: key,
        days: z.number().int().min(1).max(7),
        desired: z.string().date(),
      })
      .parse(data);
    const result = calendar(s, w, now);
    check(
      result.waitlist &&
        result.dates.some(
          (d) =>
            d.date === w.desired &&
            !d.outside &&
            split(s.config.settings.handoverTimes).some(
              (t) => ist(d.date, t) > now,
            ),
        ),
      "Choose a valid unavailable rental period or check live dates.",
    );
    q.details =
      w.product + " • " + w.desired + " • " + w.days + " days • " + q.details;
  }
  const o = q.id ? privateOrder(s, q) : null;
  check(
    o || (q.name && q.email && publicTopics.includes(q.topic)),
    "Use your private tracking link for this request.",
  );
  if (q.topic === "Feedback") {
    const email = (o?.customer.email || q.email!).toLowerCase();
    check(
      !s.requests.some(
        (r) =>
          r.topic === "Feedback" &&
          r.created > now - 60000 &&
          r.email.toLowerCase() === email &&
          r.details === q.details &&
          r.order === (o?.id || ""),
      ),
      "This feedback was already received. Check your private link.",
    );
  }
  const amount =
    q.topic === "Extension" ? extension(s, o!, q.days || 1, now).amount : 0;
  const token = random(),
    id = ref(now, "ASK");
  s.requests.unshift({
    id,
    order: o?.id || "",
    created: now,
    topic: q.topic,
    ...feedback,
    name: o?.customer.name || q.name!,
    email: o?.customer.email || q.email!,
    details: q.details,
    days: q.days || 1,
    status: "New",
    amount,
    response: "",
    kind: "",
    secret: hash(token),
  });
  if (o) history(o, q.topic + " requested", now);
  return { id, token, amount };
}
export function followUp(s: State, data: unknown, now: number) {
  const input = z
    .object({ id: key, token: key, ticket: key, message: text.min(2) })
    .parse(data);
  const ticket = s.requests.find((r) => r.id === input.ticket);
  check(
    ticket &&
      ticket.topic === "Feedback" &&
      (ticket.order
        ? ticket.order === input.id && !!privateOrder(s, input)
        : ticket.id === input.id && ticket.secret === hash(input.token)),
    "Check your private feedback link.",
  );
  check(
    ["New", "Reviewing", "Awaiting customer response"].includes(ticket.status),
    "This conversation has closed.",
  );
  const thread = (ticket.thread ??= []);
  check(thread.length < 40, "This thread is full. Contact support.");
  const last = thread.at(-1);
  check(
    !(last?.from === "Customer" && last.message === input.message),
    "Message already received.",
  );
  thread.push({ at: now, from: "Customer", message: input.message });
  ticket.status = "Reviewing";
  return ticket.id;
}
const payment = z.object({
  type: z.enum([
    "Rental",
    "Deposit",
    "Refund",
    "Deposit refund",
    "Deduction",
    "Processing",
    "Cancelled",
    "Failed",
    "Pending refund",
  ]),
  amount: paise.min(1),
  method: key,
  reference: key,
  evidence: text,
  settles: key.optional(),
  verified: z.boolean(),
});
function record(s: State, o: Order, data: unknown, now: number) {
  const p = payment.parse(data),
    b = balance(o);
  check(
    !s.orders.some((x) =>
      x.payments.some(
        (t) => t.reference.toLowerCase() === p.reference.toLowerCase(),
      ),
    ),
    "Transaction reference already recorded.",
  );
  const inactive = ended.includes(o.status),
    returned = ["Inspected", "Completed"].includes(o.status);
  if (["Processing", "Cancelled", "Failed", "Pending refund"].includes(p.type))
    p.verified = false;
  else
    check(
      p.verified,
      "Verify the transaction or reviewed deduction before recording it.",
    );
  if (["Processing", "Cancelled", "Failed"].includes(p.type))
    check(
      !inactive &&
        !returned &&
        stages.indexOf(o.status) >= 2 &&
        p.amount <= b.due + b.security,
      "Check order approval and outstanding amount.",
    );
  if (["Rental", "Deposit"].includes(p.type)) {
    check(
      !inactive && !returned && stages.indexOf(o.status) >= 2,
      "Approve the rental first.",
    );
    check(
      p.amount <= (p.type === "Rental" ? b.due : b.security),
      "Amount exceeds the outstanding balance.",
    );
  }
  if (p.type === "Refund")
    check(p.amount <= b.revenue, "Refund exceeds collections.");
  if (["Deposit refund", "Deduction"].includes(p.type)) {
    check(
      (returned || inactive) && p.amount <= b.held,
      "Complete inspection first and check the deposit balance.",
    );
    if (p.type === "Deduction")
      check(
        returned &&
          p.evidence.length >= 8 &&
          o.checks.some((x) => x.type === "Return" && x.photos.length),
        "Document the reason and upload return evidence first.",
      );
  }
  const refund = p.type === "Refund" || p.type === "Deposit refund";
  check(
    !p.settles || refund,
    "Only verified refunds can settle a pending reference.",
  );
  const remaining = b.held + b.revenue - b.pending;
  if (p.type === "Pending refund") {
    check(
      p.amount <= remaining && p.amount <= Math.max(b.held, b.revenue),
      "Amount exceeds unallocated funds. Request rental and deposit refunds separately.",
    );
  }
  if (refund && p.settles) {
    const pending = o.payments.find(
      (v) => v.type === "Pending refund" && v.reference === p.settles,
    );
    check(
      pending && pending.amount - (pending.settledAmount || 0) >= p.amount,
      "Select the matching pending reference and amount.",
    );
    pending.settledAmount = (pending.settledAmount || 0) + p.amount;
    if (pending.settledAmount === pending.amount)
      pending.type = "Refund reconciled";
  } else if (refund || p.type === "Deduction") {
    check(!refund || !b.pending, "Select the pending refund reference first.");
    check(p.amount <= remaining, "Funds are reserved for a pending refund.");
  }
  o.payments.push({ ...p, at: now });
  history(o, p.type + " • " + money(p.amount), now);
  if (balance(o).paid && ["Approved", "Awaiting Payment"].includes(o.status))
    move(o, "Confirmed", now);
}
export function adminChange(s: State, body: unknown, now: number) {
  const { op, id, value } = z
    .object({ op: key, id: key.optional(), value: z.unknown() })
    .parse(body);
  if (op === "configure") {
    const c: Config = configSchema.parse(value);
    check(!c.products.some(p=>p.id==="PRIVATE_TEST"), "Reserved product ID.");
    if(s.config.privateOffer)c.privateOffer=s.config.privateOffer;
    validate(c);
    if (
      JSON.stringify(c.policies) !== JSON.stringify(s.config.policies) ||
      c.settings.refundTimeline !== s.config.settings.refundTimeline ||
      c.products.some((p) => {
        const old = s.config.products.find((x) => x.id === p.id);
        return (
          p.deposit !== (old?.deposit || 0) || p.conditions !== old?.conditions
        );
      })
    )
      c.settings.policiesApproved = false;
    c.version = String(s.revision + 2);
    for (const o of s.orders.filter(occupied)) {
      for (const [j, uid] of o.units.entries()) {
        const u = c.inventory.find((x) => x.id === uid);
        check(
          u && u.kind === o.kinds[j],
          "Keep assigned equipment IDs and kinds until return.",
        );
        const prev = s.config.inventory.find((x) => x.id === uid);
        if (
          u.supplier !== prev?.supplier ||
          JSON.stringify(c.suppliers.find((x) => x.id === u.supplier)) !==
            JSON.stringify(s.config.suppliers.find((x) => x.id === u.supplier))
        )
          check(
            permitted(
              c,
              { ...u, state: "Ready", blockStart: "", blockEnd: "" },
              o.start,
              o.blockedUntil,
            ),
            "Supplier change conflicts with " + o.id,
          );
      }
    }
    s.config = c;
    return "Configuration";
  }
  if (op === "pause") {
    s.config.settings.paused = true;
    return "Emergency stop";
  }
  if (op === "link") {
    const t = s.requests.find((v) => v.id === id),
      o = s.orders.find((v) => v.id === value);
    check(
      t &&
        ["Waitlist", "Game or accessory"].includes(t.topic) &&
        o &&
        !t.order &&
        t.email.toLowerCase() === o.customer.email &&
        o.verified,
      "Verify the contact and use an order with the same email.",
    );
    t.order = o.id;
    history(o, "Enquiry linked", now);
    return o.id;
  }
  if (op === "expense") {
    const x = z
      .object({
        category: key,
        order: z.string().max(64),
        amount: paise.min(1),
        description: text.min(1),
      })
      .parse(value);
    check(!x.order || s.orders.some((o) => o.id === x.order), "Unknown order.");
    s.expenses.unshift({ ...x, id: ref(now, "EXP"), created: now });
    return x.order || x.category;
  }
  if (op === "request") {
    const r = s.requests.find((x) => x.id === id);
    check(r, "Unknown request.");
    const v = z
      .object({
        status: z.enum([
          "Reviewing",
          "Awaiting customer response",
          "Declined",
          "Quoted",
          "Accepted",
          "Scheduled",
          "Completed",
          "Rejected",
        ]),
        response: text,
        amount: paise,
        kind: z.string().max(50),
      })
      .parse(value);
    if (r.topic === "Feedback")
      check(
        [
          "Reviewing",
          "Awaiting customer response",
          "Declined",
          "Completed",
          "Rejected",
        ].includes(v.status) &&
          !v.amount &&
          !v.kind,
        "Feedback cannot be quoted or scheduled.",
      );
    else
      check(
        !["Awaiting customer response", "Declined"].includes(v.status),
        "Choose a valid request status.",
      );
    if (v.status === "Awaiting customer response")
      check(
        v.response,
        "Ask a question before waiting for a customer response.",
      );
    const o = s.orders.find((x) => x.id === r.order);
    check(
      !["Scheduled", "Completed", "Rejected", "Declined"].includes(r.status) ||
        (r.status === "Scheduled" && v.status === "Completed"),
      "Request already processed.",
    );
    if (v.status === "Scheduled" && r.status !== "Scheduled") {
      check(
        !o?.gateway || o.gateway.state === "paid",
        "Wait for checkout verification.",
      );
      check(
        o && o.product!=="PRIVATE_TEST" && !ended.includes(o.status),
        "Link an active order before scheduling.",
      );
      if (r.topic === "Extension") {
        const x = extension(s, o, r.days, now);
        check(
          x.amount === r.amount && v.amount === r.amount,
          "Requote this extension before approval.",
        );
        o.end = x.end;
        o.days += r.days;
        o.blockedUntil = x.end + s.config.settings.bufferMinutes * 60000;
        o.base += x.amount - r.days * o.dailyExtras;
        o.extras += r.days * o.dailyExtras;
        o.plan = s.config.products.find((p) => p.id === o.product)!.plans[
          o.days - 1
        ].name;
        if (["Return Due", "Collection Scheduled"].includes(o.status))
          move(o, "Rental Active", now);
        history(o, "Extension approved • " + stamp(o.end), now);
      } else if (r.topic === "Game or accessory") {
        check(
          r.status === "Accepted" &&
            v.kind &&
            v.amount === r.amount &&
            v.kind === r.kind &&
            stages.indexOf(o.status) < 5,
          "Confirm acceptance and inventory kind before preparation.",
        );
        const kinds = [...o.kinds, v.kind],
          units = allocate(s, kinds, o.start, o.end, now, o.id, o.units);
        check(units, "No authorised unit for these dates.");
        o.kinds = kinds;
        o.units = units;
        o.blockedUntil = o.end + s.config.settings.bufferMinutes * 60000;
        o.games += v.amount;
        o.additionalTitles.push(r.details);
        history(o, "Quotation added • " + money(v.amount), now);
      } else check(false, "Use order controls to change the schedule.");
      o.invoice = "";
      if (
        !balance(o).paid &&
        ["Confirmed", "Preparing", "Out for Delivery"].includes(o.status)
      )
        move(o, "Awaiting Payment", now);
    }
    if (
      r.topic === "Feedback" &&
      v.response &&
      (v.response !== r.response || r.thread?.at(-1)?.from === "Customer")
    ) {
      (r.thread ??= []).push({ at: now, from: "Escape", message: v.response });
    }
    Object.assign(r, v);
    return r.id;
  }
  const o = s.orders.find((x) => x.id === id);
  check(o, "Unknown order.");
  check(o.product!=="PRIVATE_TEST","Payment tests are read-only. No fulfilment.");
  check(
    !o.gateway ||
      o.gateway.state === "paid" ||
      ["verify", "details"].includes(op),
    "Reconcile this gateway attempt before changing the rental.",
  );
  const index = stages.indexOf(o.status),
    b = balance(o);
  if (op === "verify") {
    check(!ended.includes(o.status), "Order closed.");
    o.verified = true;
    o.emailVerified = value === "email";
    history(
      o,
      o.emailVerified ? "Email verified by staff" : "Phone verified by staff",
      now,
    );
  } else if (op === "payment") record(s, o, value, now);
  else if (op === "details") {
    const v = z
      .object({ notes: text, driver: text, route: text, address: text.min(6) })
      .parse(value);
    o.notes = v.notes;
    o.driver = v.driver;
    o.route = v.route;
    o.customer.address = v.address;
  } else if (op === "schedule") {
    const v = z
        .object({ start: z.number().int(), units: z.array(key) })
        .parse(value),
      end = v.start + o.days * day;
    check(
      index >= 0 && index < 7 && v.start > now && validTime(s.config, v.start),
      "Choose a future handover window before delivery.",
    );
    const units = allocate(s, o.kinds, v.start, end, now, o.id, v.units);
    check(units, "Assignment conflicts with an inventory or supplier window.");
    o.invoice = "";
    o.units = units;
    o.start = v.start;
    o.end = end;
    o.blockedUntil = end + s.config.settings.bufferMinutes * 60000;
    if (index > 4) {
      o.checks = o.checks.filter((x) => x.type !== "Dispatch");
      move(o, "Confirmed", now);
    }
    history(o, "Delivery rescheduled • " + stamp(o.start), now);
  } else if (op === "inspection") {
    const v = z
      .object({
        details: text.min(5),
        photos: z.array(z.string().uuid()).max(8),
        checked: z.literal(true),
      })
      .parse(value);
    check(
      index === 5 || index === 12,
      "Start preparation or return inspection first.",
    );
    o.checks.push({ ...v, type: index === 5 ? "Dispatch" : "Return", at: now });
    history(
      o,
      index === 5
        ? "Equipment checklist completed"
        : "Return checklist completed",
      now,
    );
  } else if (op === "invoice") {
    check(index >= 2, "Approve this request before invoicing.");
    o.invoice ||= ref(now, "INV");
  } else if (op === "transition") {
    const v = z
      .object({
        status: key,
        pass: text.optional(),
        confirmed: z.boolean().optional(),
      })
      .parse(value);
    check(index >= 0 && index < 14, "Order closed.");
    if (v.status === "Cancelled" || v.status === "Rejected")
      check(
        index < 7 && (v.status === "Cancelled" || index < 2),
        "Equipment must be returned before closing.",
      );
    else if (v.status === "Preparing" && index === 6)
      history(o, "Delivery unsuccessful", now);
    else {
      check(
        v.status === stages[index + 1] ||
          (v.status === "Approved" && index === 0) ||
          (v.status === "Collection Scheduled" && index === 8),
        "Refresh the order and follow its current stage.",
      );
      if (["Approved", "Out for Delivery", "Delivered"].includes(v.status))
        check(
          o.verified &&
            o.end > now &&
            allocate(s, o.kinds, o.start, o.end, now, o.id, o.units),
          "Verify contact and check equipment, deadlines and dates first.",
        );
      if (v.status === "Approved") o.expires = 0;
      if (index >= 3 && index <= 6)
        check(b.paid, "Verify rental and deposit payments before fulfilment.");
      if (v.status === "Out for Delivery")
        check(
          o.driver && o.checks.some((x) => x.type === "Dispatch"),
          "Assign delivery staff and inspect the kit first.",
        );
      if (v.status === "Delivered") {
        check(
          v.pass === o.pass && v.confirmed,
          "Confirm the kit and verify the handover pass.",
        );
        check(
          now >= o.start - 30 * 60000 && now <= o.start + 30 * 60000,
          "Outside the agreed handover window. Reschedule before delivery.",
        );
        o.pass = "";
      }
      if (v.status === "Inspected")
        check(
          o.checks.some((x) => x.type === "Return"),
          "Complete the return checklist first.",
        );
      if (v.status === "Completed")
        check(
          !b.held && !b.pending,
          "Reconcile the deposit and pending refunds first.",
        );
    }
    move(o, v.status, now);
  } else check(false, "Unknown action.");
  return o.id;
}
