"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { Menu, Bell, ArrowUpRight, Maximize, LogOut } from "lucide-react";
import { State, Order } from "./engine";
import { api, stamp, money, dateKey, day, ended, stages } from "./catalog";
import { alerts, finance, orderMargin } from "./finance";
import { balance, charge } from "./ledger";
import { Editor, sections, Change } from "./editor";
import { Detail, RequestCard, values } from "./detail";
const pages = [
  "Overview",
  "Orders",
  "Live Operations",
  "Rental Calendar",
  "Products",
  "Inventory",
  "Rental Plans",
  "Add-ons",
  "Active Rentals",
  "Delivery & Collection",
  "Returns & Inspections",
  "Customers",
  "Payments",
  "Invoices",
  "Security Deposits",
  "Suppliers",
  "Expenses",
  "Financial Analytics",
  "Offers & Coupons",
  "Promotional Banners",
  "Support Requests",
  "Notifications",
  "Website Management",
  "Service Areas",
  "Rental Policies",
  "Settings",
  "Audit Logs",
];
function csv(rows: Record<string, unknown>[]) {
  const escape = (v: unknown) => {
    const str = String(v ?? "");
    return (
      '"' +
      (/^[=+@\-\t\r]/.test(str) ? "'" : "") +
      str.replaceAll('"', '""') +
      '"'
    );
  };
  const data = [Object.keys(rows[0]), ...rows.map((r) => Object.values(r))]
    .map((row) => row.map(escape).join(","))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "text/csv" }));
  a.download = "escape-records.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function Table({
  rows,
  open,
}: {
  rows: Record<string, unknown>[];
  open: (id: string) => void;
}) {
  return rows.length ? (
    <>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {Object.keys(rows[0]).map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {Object.entries(r).map(([k, v]) => (
                  <td key={k}>
                    {k === "Order" && v ? (
                      <button className="icon" onClick={() => open(String(v))}>
                        {String(v)}
                      </button>
                    ) : (
                      String(v ?? "")
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button className="icon" onClick={() => csv(rows)}>
        Export CSV ↓
      </button>
    </>
  ) : (
    <p className="panel">No matching records.</p>
  );
}
function Metrics({ entries }: { entries: Record<string, unknown> }) {
  return (
    <div className="metrics">
      {Object.entries(entries).map(([k, v]) => (
        <div className="panel" key={k}>
          <small>{k}</small>
          <h3>{String(v)}</h3>
        </div>
      ))}
    </div>
  );
}
function Chart({ s }: { s: State }) {
  const [mode, set] = useState("Daily collections");
  const data: Record<string, number> = {};
  function add(label: string, n: number) {
    data[label] = (data[label] || 0) + n;
  }
  const counts = ["Order dates", "Duration", "Equipment days"].includes(mode);
  for (const o of s.orders) {
    if (mode === "Order dates") add(dateKey(o.created), 1);
    else if (!ended.includes(o.status) || o.status === "Completed") {
      if (mode === "Duration") add(o.days + " days", 1);
      if (mode === "Product contribution") add(o.title, orderMargin(s, o));
      if (mode === "Equipment days") o.units.forEach((u) => add(u, o.days));
      for (const p of o.payments)
        if (p.verified) {
          if (mode === "Payment breakdown") add(p.type, p.amount);
          if (
            mode === "Daily collections" &&
            ["Rental", "Refund"].includes(p.type)
          )
            add(dateKey(p.at), p.type === "Rental" ? p.amount : -p.amount);
        }
    }
  }
  if (mode === "Delivery costs")
    for (const e of s.expenses)
      if (["Delivery", "Collection"].includes(e.category))
        add(dateKey(e.created), e.amount);
  if (mode === "Revenue and expenses") {
    const f = finance(s, Date.now());
    add("Revenue", f.revenue);
    add("Expenses", f.expenses);
  }
  return (
    <div className="panel stack">
      <select
        aria-label="Chart"
        value={mode}
        onChange={(e) => set(e.target.value)}
      >
        {[
          "Daily collections",
          "Order dates",
          "Duration",
          "Revenue and expenses",
          "Payment breakdown",
          "Product contribution",
          "Equipment days",
          "Delivery costs",
        ].map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      {!Object.keys(data).length && <p>No activity yet for this chart.</p>}
      {Object.entries(data)
        .sort()
        .map(([k, n]) => (
          <div key={k}>
            <div className="between">
              <span>{k}</span>
              {counts ? n : money(n)}
            </div>
            <div
              className="meter"
              style={{
                width:
                  (Math.abs(n) /
                    Math.max(1, ...Object.values(data).map(Math.abs))) *
                    100 +
                  "%",
              }}
            />
          </div>
        ))}
    </div>
  );
}
export function Centre({ signedIn }: { signedIn: boolean }) {
  const [session, login] = useState(signedIn),
    [s, load] = useState<State>(),
    [page, select] = useState("Overview"),
    [msg, set] = useState(""),
    [id, focus] = useState(""),
    [query, search] = useState(""),
    [date, filter] = useState(""),
    [thin, toggle] = useState(false),
    [board, view] = useState(false),
    [dense, compact] = useState(false),
    [status, pick] = useState(""),
    [privacy, hide] = useState(true),
    [time, tick] = useState(0),
    [chart, show] = useState(true);
  const busy = useRef(false);
  const refresh = useCallback(async () => {
    try {
      const state = await api("admin");
      load((v: State | undefined) =>
        !v || v.revision <= state.revision ? state : v,
      );
    } catch (e) {
      set((e as Error).message);
      if ((e as Error).message.includes("Sign in")) login(false);
    }
  }, []);
  useEffect(() => {
    if (session) refresh();
  }, [session, refresh]);
  useEffect(() => {
    tick(Date.now());
    show(localStorage.getItem("charts") !== "off");
    if (innerWidth < 900) toggle(true);
    function route() {
      const name = decodeURIComponent(location.hash.slice(1));
      if (name.startsWith("ESC-")) {
        focus(name);
        select("Orders");
      } else {
        focus("");
        select(pages.includes(name) ? name : "Overview");
      }
    }
    route();
    window.addEventListener("hashchange", route);
    const t = setInterval(() => tick(Date.now()), 1000);
    return () => {
      clearInterval(t);
      window.removeEventListener("hashchange", route);
    };
  }, []);
  useEffect(() => {
    if (!session || page in sections) return;
    const t = setInterval(() => {
      if (!busy.current) refresh();
    }, 20000);
    return () => clearInterval(t);
  }, [page, session, refresh]);
  function go(p: string) {
    location.hash = encodeURIComponent(p);
    if (!p.startsWith("ESC-")) {
      focus("");
      select(p);
    } else focus(p);
    if (innerWidth < 900) toggle(true);
    set("");
    pick("");
    window.scrollTo(0, 0);
  }
  const change: Change = async (op, value, id) => {
    if (busy.current) return false;
    busy.current = true;
    try {
      await api("change", { op, value, id, revision: s?.revision });
      await refresh();
      set("Saved • " + op);
      return true;
    } catch (e) {
      set((e as Error).message);
      return false;
    } finally {
      busy.current = false;
    }
  };
  if (!session)
    return (
      <main className="shell login">
        <form
          className="panel stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const res = await fetch("/api/admin", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "login",
                ...values(e.currentTarget),
              }),
            });
            if (res.ok) {
              login(true);
              set("");
            } else
              set(
                (await res.json().catch(() => null))?.error ||
                  "Login unavailable",
              );
          }}
        >
          <img width="98" alt="Escape" src="/escape-logo.webp" />
          <h2>Control Centre</h2>
          <label>
            Staff email
            <input type="email" required name="email" autoComplete="username" />
          </label>
          <label>
            Password
            <input
              type="password"
              name="password"
              required
              autoComplete="current-password"
            />
          </label>
          <button className="btn">Sign in</button>
          <span role="alert">{msg}</span>
        </form>
      </main>
    );
  if (!s)
    return (
      <div className="loading">
        {msg || "Loading control centre…"}
        <button className="btn" onClick={refresh}>
          Refresh
        </button>
      </div>
    );
  const { orders, config: c } = s,
    f = finance(s, time),
    notes = alerts(s, time),
    q = query.toLowerCase().trim();
  const detail = orders.find((x) => x.id === id);
  const list = orders.filter(
    (o) =>
      (!q ||
        [
          o.id,
          o.customer.name,
          o.customer.email,
          o.customer.phone,
          ...o.units,
          ...o.payments.map((p) => p.reference),
        ]
          .join(" ")
          .toLowerCase()
          .includes(q)) &&
      (!date ||
        [dateKey(o.start), dateKey(o.end), dateKey(o.created)].includes(date) ||
        o.payments.some((p) => dateKey(p.at) === date)) &&
      (!status || o.status === status),
  );
  const rows = list.filter((o) => {
    const i = stages.indexOf(o.status);
    return page === "Active Rentals"
      ? i >= 7 && i <= 10
      : page === "Delivery & Collection"
        ? i >= 4 && i <= 10
        : page === "Returns & Inspections"
          ? i >= 10 && i <= 13
          : page === "Security Deposits"
            ? !!o.deposit
            : true;
  });
  const pending = orders.filter((x) =>
      ["Pending Approval", "Under Review"].includes(x.status),
    ),
    live = orders.filter(
      (o) => stages.indexOf(o.status) >= 7 && stages.indexOf(o.status) <= 10,
    );
  const deliveries = orders
    .filter((o) =>
      ["Confirmed", "Preparing", "Out for Delivery"].includes(o.status),
    )
    .sort((a, b) => a.start - b.start);
  const returns = [...live].sort((a, b) => a.end - b.end);
  const free = c.inventory.filter(
    (u) =>
      u.kind === "PS5" &&
      u.authorised &&
      u.state === "Ready" &&
      (!u.supplier ||
        c.suppliers.some(
          (v) =>
            v.id === u.supplier &&
            v.permission &&
            v.from <= dateKey(time) &&
            dateKey(time) <= v.until &&
            Date.parse(v.deadline) > time,
        )) &&
      !(
        u.blockStart &&
        dateKey(time) >= u.blockStart &&
        dateKey(time) <= u.blockEnd
      ) &&
      !orders.some(
        (o) =>
          o.units.includes(u.id) &&
          !ended.includes(o.status) &&
          o.status !== "Inspected" &&
          o.start <= time &&
          (o.blockedUntil > time || stages.indexOf(o.status) >= 7),
      ),
  );
  const financial = {
    "Collected revenue": money(f.revenue),
    "Outstanding rental": money(f.outstanding),
    "Deposits held": money(f.held),
    Expenses: money(f.expenses),
    "Operating profit": money(f.profit),
    "Investment recovery": f.recovery,
    "Gross margin": money(f.margin),
    "Revenue / booked day": f.perDay,
    Utilisation: f.utilisation,
    "Unused kit days": f.unused,
  };
  const payments = rows.flatMap((o) =>
    o.payments.map((p) => ({
      Order: o.id,
      Customer: o.customer.name,
      Transaction: p.reference,
      Type: p.type,
      Amount: money(p.amount),
      Method: p.method,
      Verified: p.verified,
      Date: stamp(p.at),
      Balance: money(balance(o).due),
    })),
  );
  const notices = (
    <div className="stack">
      {notes.length ? (
        notes.map((n, i) => (
          <button
            className="icon"
            key={i}
            onClick={() =>
              go(
                n.id ||
                  (n.text.includes("supplier")
                    ? "Suppliers"
                    : "Support Requests"),
              )
            }
          >
            {n.id} {n.text}
          </button>
        ))
      ) : (
        <p>No pending alerts.</p>
      )}
    </div>
  );
  const orderTable = (
    <Table
      open={go}
      rows={rows.map((o) => ({
        Order: o.id,
        Customer: o.customer.name,
        Status: o.status,
        Delivery: stamp(o.start),
        Return: stamp(o.end),
        Rental: money(charge(o)),
        Deposit: money(o.deposit),
        Held: money(balance(o).held),
        Payment: balance(o).status,
        Due: money(balance(o).due),
        Driver: o.driver,
        Invoice: o.invoice,
      }))}
    />
  );
  const clock = (o?: Order, ret = false) =>
    o
      ? stamp(ret ? o.end : o.start) + (privacy ? "" : " • " + o.customer.name)
      : "—";
  return (
    <div className={"centre " + (thin ? "thin " : "") + (dense ? "dense" : "")}>
      <aside className="rail">
        <img src="/escape-logo.webp" width="70" alt="Escape" />
        {pages.map((p) => (
          <button
            key={p}
            className={p === page ? "chosen" : ""}
            onClick={() => {
              go(p);
              search("");
              filter("");
            }}
          >
            {p}
          </button>
        ))}
      </aside>
      <div className="desk stack">
        <div className="between">
          <button
            className="icon"
            onClick={() => toggle(!thin)}
            aria-label="Toggle navigation"
          >
            <Menu />
          </button>
          <b>ESCAPE CONTROL CENTRE</b>
          <div className="row">
            <button className="icon" onClick={() => go("Notifications")}>
              <Bell size={17} />
              {notes.length}
            </button>
            <button
              className="icon"
              aria-label="Sign out"
              onClick={async () => {
                await fetch("/api/admin", {
                  method: "POST",
                  body: '{"action":"logout"}',
                });
                location.reload();
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
        <div className="between">
          <h2>{detail ? "Order details" : page}</h2>
          <button className="icon" onClick={refresh}>
            Refresh data
          </button>
        </div>
        {msg && (
          <div role="status" className="notice toast" onClick={() => set("")}>
            {msg} ×
          </div>
        )}
        {!detail && page !== "Live Operations" && (
          <div className="row tools">
            <input
              type="search"
              aria-label="Search orders"
              placeholder="Order, customer, unit or transaction"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <input
              type="date"
              aria-label="Filter by date"
              value={date}
              onChange={(e) => filter(e.target.value)}
            />
            <select
              aria-label="Filter status"
              value={status}
              onChange={(e) => pick(e.target.value)}
            >
              <option value="">All statuses</option>
              {[...stages, "Expired", "Cancelled", "Rejected"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
            <button className="icon" onClick={() => compact(!dense)}>
              {dense ? "Comfortable" : "Compact"}
            </button>
          </div>
        )}
        {detail ? (
          <Detail
            key={detail.id}
            s={s}
            o={detail}
            change={change}
            close={() => go("Orders")}
          />
        ) : (
          <>
            {(query || date || status) &&
              ![
                "Orders",
                "Payments",
                "Delivery & Collection",
                "Active Rentals",
                "Returns & Inspections",
                "Invoices",
                "Security Deposits",
                "Rental Calendar",
              ].includes(page) &&
              orderTable}
            {page in sections && (
              <Editor
                key={page + ":" + s.revision}
                page={page}
                s={s}
                change={change}
              />
            )}
            {s.revision === -1 && (
              <div className="notice">
                Database upgrade pending. Only Support Requests can be read.
                Rental operations are disabled until the V2 migration is
                applied.
              </div>
            )}
            {page === "Overview" && (
              <>
                <div className="row">
                  {c.settings.paused ? (
                    <button
                      className="btn ghost"
                      onClick={() => go("Settings")}
                    >
                      Orders paused • Settings
                    </button>
                  ) : (
                    <button
                      className="btn danger"
                      onClick={() => change("pause")}
                    >
                      Stop new orders
                    </button>
                  )}
                  <a className="btn" href="/rent">
                    Create order
                  </a>
                  {[
                    "Orders",
                    "Products",
                    "Payments",
                    "Delivery & Collection",
                    "Returns & Inspections",
                    "Expenses",
                  ].map((p) => (
                    <button className="icon" key={p} onClick={() => go(p)}>
                      {p} <ArrowUpRight size={14} />
                    </button>
                  ))}
                </div>
                <Metrics
                  entries={{
                    Orders: orders.length,
                    Pending: pending.length,
                    Confirmed: orders.filter((x) => x.status === "Confirmed")
                      .length,
                    Active: live.length,
                    "Available consoles": free.length,
                    Deliveries: deliveries.length,
                    Collections: returns.length,
                    Overdue: live.filter((x) => x.end < time).length,
                    ...financial,
                  }}
                />
                <label className="check">
                  <input
                    type="checkbox"
                    checked={chart}
                    onChange={() => {
                      localStorage.setItem("charts", chart ? "off" : "on");
                      show(!chart);
                    }}
                  />
                  Show analytics
                </label>
                {chart && <Chart s={s} />}
                <h3>Needs attention</h3>
                {notices}
              </>
            )}
            {page === "Notifications" && (
              <>
                {notices}
                <Table rows={s.audit.slice(0, 60)} open={go} />
              </>
            )}
            {page === "Audit Logs" && <Table rows={s.audit} open={go} />}
            {page === "Live Operations" && (
              <div className="oled stack">
                <div className="between">
                  <h2>
                    {new Date(time).toLocaleString("en-IN", {
                      timeZone: "Asia/Kolkata",
                    })}
                  </h2>
                  <button
                    className="icon"
                    onClick={(e) =>
                      document.fullscreenElement
                        ? document.exitFullscreen()
                        : e.currentTarget.closest(".oled")?.requestFullscreen()
                    }
                  >
                    <Maximize />
                  </button>
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={privacy}
                    onChange={() => hide(!privacy)}
                  />
                  Privacy mode
                </label>
                <Metrics
                  entries={{
                    Available: free.length,
                    Pending: pending.length,
                    "Pending payments": orders.filter(
                      (o) => !ended.includes(o.status) && !balance(o).paid,
                    ).length,
                    "Next delivery": clock(deliveries[0]),
                    "Next return": clock(returns[0], true),
                    "Urgent returns": live.filter((o) => o.end - time < day)
                      .length,
                  }}
                />
                {live.map((o) => (
                  <h3 key={o.id}>
                    {privacy ? o.units[0] : o.customer.name} •{" "}
                    {o.end < time
                      ? "Overdue"
                      : Math.ceil((o.end - time) / 60000) + " min remaining"}
                  </h3>
                ))}
                {privacy ? (
                  <strong>{notes.length} operational alerts</strong>
                ) : (
                  notices
                )}
              </div>
            )}
            {page === "Orders" && (
              <div className="row">
                <button className="btn ghost" onClick={() => view(!board)}>
                  {board ? "Table" : "Kanban"}
                </button>
                <form
                  className="row"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      go((await api("scan", values(e.currentTarget))).id);
                    } catch (e) {
                      set((e as Error).message);
                    }
                  }}
                >
                  <input name="pass" placeholder="Handover pass" required />
                  <button className="icon">Find order</button>
                </form>
              </div>
            )}
            {page === "Orders" && board ? (
              <div className="kanban">
                {Array.from(new Set(rows.map((o) => o.status))).map((t) => (
                  <section key={t}>
                    <h3>{t}</h3>
                    {rows
                      .filter((o) => o.status === t)
                      .map((o) => (
                        <button
                          className="panel"
                          key={o.id}
                          onClick={() => go(o.id)}
                        >
                          {o.customer.name}
                          <p>
                            {o.id}
                            <br />
                            {stamp(o.start)}
                          </p>
                        </button>
                      ))}
                  </section>
                ))}
                {!rows.length && <p>No orders.</p>}
              </div>
            ) : (
              [
                "Orders",
                "Payments",
                "Invoices",
                "Security Deposits",
                "Delivery & Collection",
                "Returns & Inspections",
                "Active Rentals",
              ].includes(page) && orderTable
            )}
            {page === "Rental Calendar" && (
              <Table
                open={go}
                rows={rows
                  .flatMap((o) => [
                    {
                      Order: o.id,
                      Time: o.start,
                      Event: "Delivery",
                      Equipment: o.units.join(", "),
                      Status: o.status,
                    },
                    {
                      Order: o.id,
                      Time: o.end,
                      Event: "Collection",
                      Equipment: o.units.join(", "),
                      Status: o.status,
                    },
                  ])
                  .sort((a, b) => a.Time - b.Time)
                  .map((x) => ({ ...x, Time: stamp(x.Time) }))}
              />
            )}
            {page === "Customers" && (
              <Table
                open={go}
                rows={rows.map((o) => ({
                  Order: o.id,
                  Name: o.customer.name,
                  Phone: o.customer.phone,
                  Email: o.customer.email,
                  Verified: o.verified,
                }))}
              />
            )}
            {page === "Support Requests" &&
              (s.requests.length ? (
                s.requests.map((r) => (
                  <RequestCard key={r.id + r.status} r={r} change={change} />
                ))
              ) : (
                <p>No enquiries yet.</p>
              ))}
            {page === "Payments" && (
              <>
                <Metrics
                  entries={{
                    Received: money(f.revenue),
                    Outstanding: money(f.outstanding),
                    "Partial orders": orders.filter(
                      (o) => balance(o).status === "Part paid",
                    ).length,
                    ...Object.fromEntries(
                      [
                        "Deposit",
                        "Deposit refund",
                        "Pending refund",
                        "Refund",
                        "Failed",
                      ].map((t) => [
                        t,
                        money(
                          orders
                            .flatMap((o) => o.payments)
                            .filter((p) => p.type === t)
                            .reduce((n, p) => n + p.amount, 0),
                        ),
                      ]),
                    ),
                  }}
                />
                <h3>Transaction history</h3>
                <Table open={go} rows={payments} />
              </>
            )}
            {page === "Expenses" && (
              <>
                <form
                  className="panel stack"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.currentTarget,
                      v = values(form);
                    if (
                      await change("expense", {
                        ...v,
                        amount: Math.round(+v.amount * 100),
                      })
                    )
                      form.reset();
                  }}
                >
                  <div className="two">
                    <label>
                      Category
                      <select name="category">
                        {[
                          "Delivery",
                          "Collection",
                          "Controller",
                          "Game",
                          "Maintenance",
                          "Equipment",
                          "Other",
                        ].map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Order
                      <select name="order">
                        <option value="">General expense</option>
                        {orders.map((o) => (
                          <option key={o.id}>{o.id}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Actual cost (₹)
                      <input
                        name="amount"
                        type="number"
                        min="0.01"
                        step=".01"
                        required
                      />
                    </label>
                    <label>
                      Details
                      <input name="description" required />
                    </label>
                  </div>
                  <button className="btn">Record expense</button>
                </form>
                <Table
                  open={go}
                  rows={s.expenses.map((x) => ({
                    Order: x.order,
                    Type: x.category,
                    Cost: money(x.amount),
                    Details: x.description,
                    Date: stamp(x.created),
                  }))}
                />
              </>
            )}
            {page === "Financial Analytics" && (
              <>
                <Metrics entries={financial} />
                <Chart s={s} />
                <h3>Profit Guard</h3>
                <p>
                  Order contributions allocate supplier cost by booked days.
                  Full paid supplier costs including idle days are counted once
                  in operating profit. Deposits are excluded.
                </p>
                {c.addons
                  .filter((a) => a.cost > a.price)
                  .map((a) => (
                    <strong key={a.id}>
                      {a.name} • {money(a.cost - a.price)} loss per day
                    </strong>
                  ))}
                <Table
                  open={go}
                  rows={rows
                    .filter(
                      (o) =>
                        !ended.includes(o.status) || o.status === "Completed",
                    )
                    .map((o) => ({
                      Order: o.id,
                      Revenue: money(balance(o).revenue),
                      Extras: money(o.extras),
                      Games: money(o.games),
                      Discount: money(o.discount),
                      Contribution: money(orderMargin(s, o)),
                      Forecast: money(orderMargin(s, o, true)),
                    }))}
                />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
