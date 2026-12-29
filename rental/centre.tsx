"use client";
import { useState, useEffect, useCallback, useRef } from "react";
import { PrivatePackage } from "./private-package-form";
import { recoveryFragment } from "./recovery";
import { OrderPage } from "./orders";
import { Menu, Bell, ArrowUpRight, Maximize, LogOut } from "lucide-react";
import { State, Order } from "./engine";
import {
  requestStatus,
  feedbackAreas,
  api,
  stamp,
  money,
  dateKey,
  day,
  ended,
  stages,
} from "./catalog";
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
  "Waitlist",
  "Custom Enquiries",
  "Support Requests",
  "Feedback",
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
  const [offset, paginate] = useState(0);
  const start = offset >= rows.length ? 0 : offset;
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
            {rows.slice(start, start + 20).map((r, i) => (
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
      {rows.length > 20 && (
        <div className="row">
          <button
            className="icon"
            disabled={!start}
            onClick={() => paginate(start - 20)}
          >
            Previous
          </button>
          {start + 1}–{Math.min(rows.length, start + 20)} of {rows.length}
          <button
            className="icon"
            disabled={start + 20 >= rows.length}
            onClick={() => paginate(start + 20)}
          >
            Next
          </button>
        </div>
      )}
      <button className="icon" onClick={() => csv(rows)}>
        Export CSV ↓
      </button>
    </>
  ) : (
    <p className="panel">
      No matching records. Clear your filters or check again after the next
      update.
    </p>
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
    if(o.product==="PRIVATE_TEST")continue;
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
export function Centre({
  signedIn,
  owner = false,
}: {
  signedIn: boolean;
  owner?: boolean;
}) {
  const [method, setMethod] = useState(""),
    [verification, setVerification] = useState(""),
    [paymentType, setType] = useState(""),
    [command, palette] = useState(false),
    [term, find] = useState("");
  const [health, report] = useState<Record<string, unknown>[]>([]),
    [diagnosis, explain] = useState("");
  const [scope, loaded] = useState("");
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        palette((v) => !v);
      }
      if (e.key === "Escape") palette(false);
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const [action, mode] = useState("login");
  const [rating, rate] = useState(""),
    [areaFilter, selectArea] = useState("");
  const [interactive, setInteractive] = useState(false);
  const proof = useRef<ReturnType<typeof recoveryFragment>>(null);
  const session = signedIn,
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
  useEffect(() => {
    setInteractive(true);
    if (signedIn) return;
    const openLink = () => {
      const link = recoveryFragment(location.hash) ??
        (new URLSearchParams(location.search).has("error_code") ? { expired: true } : null);
      if (link) {
        history.replaceState(history.state, "", location.pathname);
        set("");
        proof.current = null;
        if ("invite" in link) {
          mode("recover");
          set("Ask the owner to assign your role after accepting the invitation, then request a password reset below.");
        } else if (link.expired) {
          mode("recover");
          set("This link is invalid or expired. Request another email.");
        } else {
          proof.current = link;
          mode("link");
        }
      }
    };
    openLink();
    window.addEventListener("hashchange", openLink);
    return () => window.removeEventListener("hashchange", openLink);
  }, [signedIn]);
  const updating = action === "reset" || action === "link";
  const busy = useRef(false);
  const overview =
    !id &&
    ((page === "Overview" && !query && !date && !status) ||
      (page === "Orders" && !board));
  const latest = useRef(0);
  const refresh = useCallback(async () => {
    try {
      const token = ++latest.current;
      const state = await api("admin", { overview });
      if (token !== latest.current) return;
      loaded(overview ? "summary" : "full");
      load((v: State | undefined) =>
        !v || v.revision <= state.revision ? state : v,
      );
    } catch (e) {
      set((e as Error).message);
      if (/Sign in|Access denied/.test((e as Error).message))
        location.replace("/admin/login");
    }
  }, [overview]);
  useEffect(() => {
    if (session) refresh();
  }, [session, refresh]);
  useEffect(() => {
    tick(Date.now());
    show(localStorage.getItem("charts") !== "off");
    const compactScreen = matchMedia("(max-width: 900px)");
    const resize = () => toggle(compactScreen.matches);
    resize();
    compactScreen.addEventListener("change", resize);
    function route() {
      const name = decodeURIComponent(location.hash.slice(1));
      if (name.startsWith("ESC-")) {
        focus(name);
        select("Orders");
      } else {
        focus("");
        select(
          pages.includes(name) || (owner && name === "Owner")
            ? name
            : "Overview",
        );
      }
    }
    route();
    window.addEventListener("hashchange", route);
    const t = setInterval(() => tick(Date.now()), 15000);
    return () => {
      compactScreen.removeEventListener("change", resize);
      clearInterval(t);
      window.removeEventListener("hashchange", route);
    };
  }, []);
  useEffect(() => {
    if (!session || page in sections) return;
    const t = setInterval(() => {
      if (!busy.current && !document.hidden) refresh();
    }, 20000);
    return () => clearInterval(t);
  }, [page, session, refresh]);
  function go(p: string) {
    palette(false);
    find("");
    location.hash = encodeURIComponent(p);
    if (!p.startsWith("ESC-")) {
      focus("");
      select(p);
    } else focus(p);
    if (innerWidth < 900) toggle(true);
    set("");
    pick("");
    search("");
    filter("");
    rate("");
    selectArea("");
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
      <main className="shell login" data-recovery="link-and-code" data-mail="smtp-v1">
        <form
          className="panel stack"
          method="post"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!interactive || busy.current) return;
            busy.current = true;
            setInteractive(false);
            set("");
            try {
              const loginForm = e.currentTarget;
              const { confirmation, ...fields } = values(loginForm);
              if (updating && confirmation !== fields.password) {
                set("Passwords do not match.");
                return;
              }
              const res = await fetch("/api/admin", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: updating ? "reset" : action,
                  ...fields,
                  ...(action === "link" ? proof.current : {}),
                }),
              });
              if (res.ok) {
                if (action === "recover") {
                  mode("reset");
                  set(
                    "If eligible, check your inbox and spam for the newest reset link or code. Delivery is not confirmed.",
                  );
                } else if (updating) {
                  proof.current = null;
                  mode("login");
                  set("Password updated. Sign in again.");
                  loginForm.reset();
                } else location.replace("/admin");
              } else
                set(
                  (await res.json().catch(() => null))?.error ||
                    "Login unavailable",
                );
            } catch {
              set(
                "Could not reach the sign-in service. Check your connection and retry.",
              );
            } finally {
              busy.current = false;
              setInteractive(true);
            }
          }}
        >
          <img width="98" alt="Escape" src="/escape-logo.webp" />
          <h2>{action === "link" ? "Set a new password" : "Control Centre"}</h2>
          {action !== "link" && <label>
            Staff email
            <input type="email" required name="email" autoComplete="username" />
          </label>}
          {action === "reset" && (
            <label>
              Recovery code
              <input
                required
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
              />
            </label>
          )}
          {action !== "recover" && (
            <label>
              {updating
                ? "New password • 12 or more characters"
                : "Password"}
              <input
                type="password"
                name="password"
                key={action}
                minLength={updating ? 12 : undefined}
                maxLength={updating ? 128 : 256}
                required
                autoComplete={
                  updating ? "new-password" : "current-password"
                }
              />
            </label>
          )}
          {updating && (
            <label>
              Confirm new password
              <input name="confirmation" type="password" autoComplete="new-password"
                required minLength={12} maxLength={128} />
            </label>
          )}
          {action === "login" && (
            <details>
              <summary>Use an authenticator code</summary>
              <input
                name="totp"
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-label="Authenticator code"
              />
            </details>
          )}
          <button className="btn" disabled={!interactive}>
            {action === "login"
              ? "Sign in"
              : action === "recover"
                ? "Send reset email"
                : "Update password"}
          </button>
          <button
            type="button"
            className="icon"
            onClick={() => {
              if (busy.current) return;
              proof.current = null;
              mode(action === "login" ? "recover" : "login");
              set("");
            }}
          >
            {action === "login" ? "Forgot password?" : "Back to sign in"}
          </button>
          <span role="alert">{msg}</span>
        </form>
      </main>
    );
  if (!s || scope !== (overview ? "summary" : "full"))
    return (
      <div className="loading">
        {msg || "Loading control centre…"}
        <button className="btn" onClick={refresh}>
          Refresh
        </button>
      </div>
    );
  const { config: c } = s,
    orders = s.orders.filter(o=>o.product!=="PRIVATE_TEST"),
    f = finance(s, time),
    notes = alerts(s, time),
    q = query.toLowerCase().trim();
  const detail = s.orders.find((x) => x.id === id);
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
    o.payments
      .filter((p) => !date || dateKey(p.at) === date)
      .map((p) => ({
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
        {(owner ? ["Owner", ...pages] : pages).map((p) => (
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
          <button className="icon" onClick={() => palette(!command)}>
            Jump to · Ctrl K
          </button>
          {command && (
            <div className="palette stack">
              <input
                autoFocus
                placeholder="Find a workspace"
                value={term}
                onChange={(e) => find(e.target.value)}
              />
              <button className="icon" onClick={() => palette(false)}>
                Close
              </button>
              {(owner ? ["Owner", ...pages] : pages)
                .filter((p) => p.toLowerCase().includes(term.toLowerCase()))
                .map((p) => (
                  <button className="icon" key={p} onClick={() => go(p)}>
                    {p}
                  </button>
                ))}
            </div>
          )}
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
              aria-label={
                page === "Feedback" ? "Search feedback" : "Search orders"
              }
              placeholder={
                page === "Feedback"
                  ? "Search messages, names or references"
                  : "Order, customer, unit or transaction"
              }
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
              {(page === "Feedback"
                ? [
                    "New",
                    "Reviewing",
                    "Awaiting customer response",
                    "Resolved",
                    "Closed",
                    "Rejected",
                  ]
                : [...stages, "Expired", "Cancelled", "Rejected"]
              ).map((x) => (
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
            {page !== "Feedback" &&
              (query || date || status) &&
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
            {owner && page==="Products" && <PrivatePackage state={s} refresh={refresh} />}
            {["Owner", "Settings", "Payments"].includes(page) &&
              s.gatewayStatus && (
                <article className="panel stack">
                  <h3>
                    FamGateway ·{" "}
                    {s.gatewayStatus.enabled
                      ? "Online checkout enabled"
                      : "Online checkout disabled"}
                  </h3>
                  <p>
                    {s.gatewayStatus.configured
                      ? "Server credentials and site configured"
                      : "Gateway configuration incomplete"}{" "}
                    · Manual fallback{" "}
                    {c.settings.manualFallback ? "enabled" : "off"}
                  </p>
                  <small>
                    Configuration does not verify merchant eligibility or
                    connectivity. Open a rental to reconcile its payment.
                  </small>
                  {s.orders
                    .filter((o) =>
                      ["unknown", "review", "creating"].includes(
                        o.gateway?.state || "",
                      ),
                    )
                    .map((o) => (
                      <button
                        key={o.id}
                        className="icon"
                        onClick={() => go(o.id)}
                      >
                        {o.id} · {o.gateway?.state}
                      </button>
                    ))}
                </article>
              )}
            {page === "Settings" && (
              <article className="panel stack">
                <h3>Transactional email</h3>
                <p>Send one test to your confirmed staff inbox. Password resets use Supabase SMTP separately.</p>
                <button className="icon" onClick={async () => {
                  if (busy.current) return;
                  busy.current=true;
                  try {
                    const result = await api("testEmail");
                    set("Resend accepted the test. Check your inbox and Resend delivery log. ID " + result.id);
                  } catch (e) { set((e as Error).message); }
                  finally { busy.current=false; }
                }}>Send me a test email</button>
              </article>
            )}
            {owner && page === "Owner" && (
              <section className="stack">
                {!c.settings.paused && (
                  <button
                    className="btn danger"
                    onClick={() => {
                      if (
                        confirm(
                          "Pause new reservations? Existing orders stay active.",
                        )
                      )
                        change("pause");
                    }}
                  >
                    Pause new reservations
                  </button>
                )}
                <h3>Team access</h3>
                <form
                  className="row"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const info = values(e.currentTarget);
                    if (
                      !confirm(
                        "Change staff permission to " +
                          info.role +
                          " for " +
                          info.id +
                          "?",
                      )
                    )
                      return;
                    try {
                      await api("assign", info);
                      set("Access updated");
                    } catch (e) {
                      set((e as Error).message);
                    }
                  }}
                >
                  <input required name="id" placeholder="Supabase user UUID" />
                  <select name="role">
                    {["support", "delivery", "finance", "admin", "revoked"].map(
                      (role) => (
                        <option key={role}>{role}</option>
                      ),
                    )}
                  </select>
                  <button className="btn">Update access</button>
                </form>
                <h3>System health</h3>
                <p>
                  Last 500 measurements on this server instance. Times in
                  milliseconds except the unitless CLS score. Browser values are
                  client-reported. Errors include rejected requests.
                </p>
                <button
                  className="icon"
                  onClick={() =>
                    api("health")
                      .then(report)
                      .catch((e) => set(e.message))
                  }
                >
                  Read metrics
                </button>
                {health.length > 0 && <Table rows={health} open={go} />}
                <Metrics
                  entries={{
                    ...financial,
                    "Pending approvals": pending.length,
                    "Available consoles": free.length,
                    "Overdue returns": live.filter((o) => o.end < time).length,
                    "Paid supplier costs": money(f.supplier),
                    "Projected collections less recorded costs": money(
                      f.revenue + f.outstanding - f.expenses,
                    ),
                    "Next delivery": clock(deliveries[0]),
                    "Next collection": clock(returns[0], true),
                  }}
                />
                <Table rows={s.audit.slice(0, 10)} open={go} />
              </section>
            )}
            {["Inventory", "Overview", "Owner"].includes(page) && (
              <details>
                <summary>Availability diagnostics</summary>
                <p>
                  Orders {c.settings.opens} → {c.settings.closes} IST •
                  Equipment {c.settings.earliest} → {c.settings.latestReturn} •
                  Turnaround {c.settings.bufferMinutes} min
                </p>
                <p>
                  {[
                    c.settings.maintenance && "Maintenance",
                    c.settings.paused && "Orders paused",
                    !c.settings.deliveryEnabled && "Delivery disabled",
                    !c.settings.policiesApproved &&
                      "Policies awaiting approval",
                    !c.areas.some((a) => a.enabled) &&
                      "No enabled service areas",
                    !c.inventory.length && "Inventory empty",
                    !c.products.some((p) => p.approved) &&
                      "No approved product",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <form
                  className="row"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const v = values(e.currentTarget);
                    try {
                      const r = await api("diagnose", {
                        product: v.product,
                        days: +v.days,
                      });
                      explain(
                        [
                          r.reason,
                          ...r.diagnostics,
                          ...r.dates
                            .filter((d: any) => d.times.length)
                            .map(
                              (d: any) =>
                                d.date + " • " + d.times.length + " slots",
                            ),
                        ]
                          .filter(Boolean)
                          .join(" / "),
                      );
                    } catch (e) {
                      explain((e as Error).message);
                    }
                  }}
                >
                  <select name="product" aria-label="Check product">
                    {c.products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    name="days"
                    min="1"
                    max={c.settings.maxDays}
                    aria-label="Check days"
                    defaultValue="1"
                  />
                  <button className="btn">Check stock</button>
                </form>
                <p role="status">{diagnosis}</p>
              </details>
            )}
            {(page === "Overview" || (page === "Owner" && owner)) && (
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
                <button className="icon" onClick={() => go("Rental Calendar")}>
                  Calendar
                </button>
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
            {page === "Orders" && !board ? (
              <OrderPage
                key={JSON.stringify([query, status, date])}
                query={query}
                status={status}
                date={date}
                revision={s.revision}
                open={go}
              />
            ) : page === "Orders" && board ? (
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
            {[
              "Waitlist",
              "Custom Enquiries",
              "Support Requests",
              "Feedback",
            ].includes(page) &&
              (() => {
                const selected = s.requests.filter((r) =>
                  page === "Feedback"
                    ? r.topic === "Feedback" &&
                      (!q ||
                        [
                          r.name,
                          r.id,
                          r.email,
                          r.order,
                          r.details,
                          r.response,
                          r.thread?.map((m) => m.message).join(" "),
                          r.area,
                        ]
                          .join(" ")
                          .toLowerCase()
                          .includes(q)) &&
                      (!date || dateKey(r.created) === date) &&
                      (!status || requestStatus(r) === status) &&
                      (!rating || Number(rating) === r.rating) &&
                      (!areaFilter || r.area === areaFilter)
                    : page === "Waitlist"
                      ? r.topic === "Waitlist"
                      : page === "Custom Enquiries"
                        ? r.topic === "Game or accessory"
                        : ![
                            "Waitlist",
                            "Game or accessory",
                            "Feedback",
                          ].includes(r.topic),
                );
                const scores = selected.flatMap((r) =>
                  r.rating && r.rating >= 1 && r.rating <= 5 ? [r.rating] : [],
                );
                return (
                  <>
                    {page === "Feedback" && (
                      <section className="panel stack">
                        <div className="row">
                          <select
                            aria-label="Feedback area"
                            value={areaFilter}
                            onChange={(e) => selectArea(e.target.value)}
                          >
                            <option value="">All topics</option>
                            {feedbackAreas.map((v) => (
                              <option key={v}>{v}</option>
                            ))}
                          </select>
                          <select
                            aria-label="Rating"
                            value={rating}
                            onChange={(e) => rate(e.target.value)}
                          >
                            <option value="">All ratings</option>
                            {[5, 4, 3, 2, 1].map((n) => (
                              <option key={n} value={n}>
                                {n}/5
                              </option>
                            ))}
                          </select>
                        </div>
                        <strong>
                          {scores.length
                            ? (
                                scores.reduce((sum, v) => sum + v, 0) /
                                scores.length
                              ).toFixed(1) +
                              "/5 average · " +
                              Math.round(
                                (100 * scores.filter((v) => v >= 4).length) /
                                  scores.length,
                              ) +
                              "% rated 4 or 5"
                            : "No ratings in this selection"}
                        </strong>
                        <small>
                          {scores.length} ratings · {selected.length} matching
                          submissions
                        </small>
                        {!!selected.length && (
                          <button
                            className="icon"
                            onClick={() =>
                              csv(
                                selected.map((r) => ({
                                  Date: dateKey(r.created),
                                  Area: r.area || "",
                                  Rating: r.rating || "",
                                  Status: requestStatus(r),
                                })),
                              )
                            }
                          >
                            Export filtered ratings CSV
                          </button>
                        )}
                      </section>
                    )}
                    {selected.length ? (
                      selected.map((r) => (
                        <RequestCard
                          key={r.id + r.status}
                          r={r}
                          change={change}
                        />
                      ))
                    ) : (
                      <p>
                        No matching requests. Check your filters or refresh.
                      </p>
                    )}
                  </>
                );
              })()}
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
                <div className="row">
                  <select
                    aria-label="Verification"
                    value={verification}
                    onChange={(e) => setVerification(e.target.value)}
                  >
                    <option value="">All verification states</option>
                    <option value="true">Verified</option>
                    <option value="false">Unverified</option>
                  </select>
                  <select
                    aria-label="Payment method"
                    value={method}
                    onChange={(e) => setMethod(e.target.value)}
                  >
                    <option value="">All methods</option>
                    {[...new Set(payments.map((p) => p.Method))].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Transaction type"
                    value={paymentType}
                    onChange={(e) => setType(e.target.value)}
                  >
                    <option value="">All transactions</option>
                    {[...new Set(payments.map((p) => p.Type))].map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </div>
                <Table
                  open={go}
                  rows={payments.filter(
                    (p) =>
                      (!verification || verification === String(p.Verified)) &&
                      (!method || method === p.Method) &&
                      (!paymentType || paymentType === p.Type),
                  )}
                />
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
