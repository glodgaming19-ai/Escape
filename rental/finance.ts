import type { State, Order } from "./engine";
import { balance, charge } from "./ledger";
import { day, ended, stages, money } from "./catalog";
export function finance(s: State, now: number) {
  const valid = s.orders.filter(
    (o) => o.product !== "PRIVATE_TEST" && (!ended.includes(o.status) || o.status === "Completed"),
  );
  const paid = valid.filter((o) => balance(o).revenue > 0);
  const revenue = paid.reduce((a, x) => a + balance(x).revenue, 0);
  const supplier = s.config.suppliers.reduce(
    (n, v) => n + (v.paid ? v.cost : 0),
    0,
  );
  const expenses = s.expenses.reduce((n, v) => n + v.amount, 0) + supplier;
  const held = s.orders.reduce((a, x) => a + balance(x).held, 0);
  const outstanding = valid
    .filter((o) => o.status !== "Completed")
    .reduce((a, x) => a + balance(x).due, 0);
  const days = paid.reduce((n, v) => n + v.days, 0);
  const used = valid
    .filter((o) => stages.indexOf(o.status) >= 4)
    .reduce((n, v) => n + v.days, 0);
  const consoles = s.config.inventory.filter(
    (x) => x.kind === "PS5" && x.authorised,
  );
  const capacity = consoles.reduce((n, x) => {
    const sp = s.config.suppliers.find((y) => y.id === x.supplier);
    const start = Math.max(
      Date.parse(s.config.settings.earliest),
      sp ? Date.parse(sp.from) : 0,
    );
    const end = Math.min(
      Date.parse(s.config.settings.latestReturn),
      sp ? Date.parse(sp.until) + day : Infinity,
      sp ? Date.parse(sp.deadline) + 19800000 : Infinity,
    );
    return (
      n +
      (sp && !sp.permission ? 0 : Math.max(0, Math.floor((end - start) / day)))
    );
  }, 0);
  const margin =
    revenue -
    supplier -
    s.expenses
      .filter((x) => ["Controller", "Game", "Equipment"].includes(x.category))
      .reduce((n, x) => n + x.amount, 0);
  return {
    revenue,
    expenses,
    supplier,
    held,
    outstanding,
    margin,
    profit: revenue - expenses,
    recovery: expenses ? Math.round((revenue / expenses) * 100) + "%" : "—",
    perDay: days ? money(Math.round(revenue / days)) : "—",
    utilisation: capacity ? Math.round((used / capacity) * 100) + "%" : "—",
    unused: Math.max(0, capacity - used),
  };
}
export function orderMargin(s: State, o: Order, projected = false) {
  if (o.product==="PRIVATE_TEST") return 0;
  let result = projected ? charge(o) : balance(o).revenue;
  for (const v of s.config.suppliers) {
    const ids = s.config.inventory
      .filter((i) => i.supplier === v.id)
      .map((i) => i.id);
    if (!o.units.some((i) => ids.includes(i))) continue;
    const period = (Date.parse(v.until) - Date.parse(v.from)) / day + 1;
    const total = s.orders
      .filter(
        (x) =>
          x.units.some((i) => ids.includes(i)) &&
          (!ended.includes(x.status) || x.status === "Completed"),
      )
      .reduce((n, x) => n + x.days, 0);
    result -=
      projected || v.paid
        ? Math.round((v.cost * o.days) / Math.max(period, total))
        : 0;
  }
  return (
    result -
    s.expenses.filter((x) => x.order === o.id).reduce((n, x) => n + x.amount, 0)
  );
}
export function alerts(s: State, now: number) {
  const a: { id: string; text: string }[] = [];
  for (const o of s.orders) {
    if(o.product==="PRIVATE_TEST") continue;
    const b = balance(o),
      i = stages.indexOf(o.status);
    const add = (text: string) => a.push({ id: o.id, text });
    if (i === 0 || i === 1) add("Approval pending");
    if (b.pending) add("Refund pending • " + money(b.pending));
    else if (i >= 2 && i < 7 && !b.paid) add("Payment verification required");
    if (i >= 4 && i < 7 && o.start - now < day) add("Delivery due");
    if (i >= 7 && i <= 10 && o.end - now < day)
      add(o.end < now ? "Return overdue" : "Collection due");
    if (i === 11 || i === 12) add("Inspect returned kit");
    if ((i >= 13 || i === -1) && b.held) add("Deposit refund pending");
    if (i === -1 && b.revenue) add("Review cancellation refund");
    if (i >= 0 && orderMargin(s, o, true) < 0) {
      const transport = s.expenses
        .filter(
          (e) =>
            e.order === o.id && ["Delivery", "Collection"].includes(e.category),
        )
        .reduce((n, x) => n + x.amount, 0);
      const margin = orderMargin(s, o, true);
      add(
        "Profit Guard • " +
          money(-margin) +
          " projected loss" +
          (transport && margin + transport >= 0
            ? " after transport"
            : o.discount && margin + o.discount >= 0
              ? " after discount"
              : ""),
      );
    }
    if (
      i >= 0 &&
      i < 13 &&
      o.units.some(
        (id) => s.config.inventory.find((u) => u.id === id)?.state !== "Ready",
      )
    )
      add("Equipment requires review");
    if (o.flagged && i >= 0 && i < 2)
      add("Repeat customer • check overlapping requests");
  }
  for (const v of s.config.suppliers)
    if (
      Date.parse(v.deadline) - now < 2 * day &&
      Date.parse(v.deadline) > now - day
    )
      a.push({
        id: "",
        text: v.name + " • supplier return deadline " + v.deadline,
      });
  for (const r of s.requests)
    if (!["Completed", "Rejected"].includes(r.status))
      a.push({ id: r.order, text: r.topic + " • " + r.status + " • " + r.id });
  return a;
}
