"use client";
import { useEffect, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  CalendarDays,
  Clock3,
  CreditCard,
  Ticket,
} from "lucide-react";
import { StatusPill } from "./status-pill";
import { ist, money } from "../lib/content";

type Booking = {
  id: string;
  reference: string;
  name: string;
  plan_name: string;
  starts_at: string;
  status: string;
  platform: string;
  total: number;
  payment: string;
  minutes: number;
  email: string | null;
};
type Paid = { booking_id: string; amount: number; created_at: string };
type Audit = { id: number; action: string; target: string; created_at: string };

const istDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" });
const day = (value: string) => istDate.format(new Date(value));
const formatDay = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(value + "T00:00:00Z"));
const number = (value: number) => new Intl.NumberFormat("en-IN").format(value);

export function Counter({
  value,
  currency = false,
}: {
  value: number;
  currency?: boolean;
}) {
  const [display, setDisplay] = useState(value);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(value);
      return;
    }
    const start = performance.now();
    let frame: number;
    function update(now: number) {
      const position = Math.min(1, (now - start) / 500);
      setDisplay(Math.round(value * (1 - (1 - position) ** 3)));
      if (position < 1) frame = requestAnimationFrame(update);
    }
    frame = requestAnimationFrame(update);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <strong>{currency ? money(display) : number(display)}</strong>;
}

export function AdminOverview({
  bookings,
  payments,
  expenses,
  capacity,
  reserved,
  unavailable,
  gatewayConfigured,
  audit,
  expiredTickets,
  freeMinutes,
  slots,
  navigate,
  exportRows,
  analytics,
}: {
  bookings: Booking[];
  payments: Paid[];
  expenses: number;
  capacity: number;
  reserved: number;
  unavailable: string[];
  gatewayConfigured: boolean;
  audit: Audit[];
  expiredTickets: number;
  freeMinutes: number;
  slots: number;
  navigate: (tab: string) => void;
  exportRows: (name: string, rows: (string | number)[][]) => void;
  analytics: boolean;
}) {
  const today = day(new Date().toISOString());
  const weekAgo = new Date(Date.parse(today) - 6 * 86400000)
    .toISOString()
    .slice(0, 10);
  const [start, setStart] = useState(weekAgo);
  const [end, setEnd] = useState(today);
  const [selected, setSelected] = useState("");
  const [chartMode, setMode] = useState<"revenue" | "bookings">("revenue");
  const byBooking = new Map(bookings.map((b) => [b.id, b]));
  const gross = payments
    .filter((p) => p.amount > 0)
    .reduce((sum, p) => sum + p.amount, 0);
  const paid = payments.reduce((sum, p) => sum + p.amount, 0);
  const daily = payments
    .filter((p) => day(p.created_at) === today)
    .reduce((sum, p) => sum + p.amount, 0);
  const upcoming = bookings
    .filter(
      (b) =>
        Date.parse(b.starts_at) > Date.now() &&
        ["confirmed", "rescheduled", "ready"].includes(b.status),
    )
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const dailyRevenue = new Map<string, number>();
  for (const payment of payments) {
    const key = day(payment.created_at);
    dailyRevenue.set(key, (dailyRevenue.get(key) ?? 0) + payment.amount);
  }
  const dailyBookings = new Map<string, number>();
  for (const booking of bookings) {
    const key = day(booking.starts_at);
    dailyBookings.set(key, (dailyBookings.get(key) ?? 0) + 1);
  }
  const days = [];
  const from = Date.parse(start + "T00:00:00Z");
  const through = Date.parse(end + "T00:00:00Z");
  for (let t = from; t <= through && days.length < 93; t += 86400000) {
    const d = new Date(t).toISOString().slice(0, 10);
    days.push({
      d,
      revenue: dailyRevenue.get(d) ?? 0,
      bookings: dailyBookings.get(d) ?? 0,
    });
  }
  const point = days.find((d) => d.d === selected) ?? days.at(-1);
  const high = Math.max(1, ...days.map((p) => p[chartMode]));
  const low = Math.min(0, ...days.map((p) => p[chartMode]));
  const top = Math.min(0, low),
    range = high - top;
  const stats = [
    ["Total revenue", gross, CreditCard, true],
    ["Expenses", expenses, CreditCard, true],
    ["Net revenue", paid - expenses, CreditCard, true],
    ["Today’s revenue", daily, CreditCard, true],
    ["Total bookings", bookings.length, CalendarDays, false],
    [
      "Confirmed bookings",
      bookings.filter((b) =>
        ["confirmed", "ready", "rescheduled"].includes(b.status),
      ).length,
      CalendarDays,
      false,
    ],
    [
      "Today’s bookings",
      bookings.filter((b) => day(b.starts_at) === today).length,
      CalendarDays,
      false,
    ],
    ["Upcoming reservations", upcoming.length, CalendarDays, false],
    [
      "Live sessions",
      bookings.filter((b) => b.status === "started").length,
      Activity,
      false,
    ],
    [
      "Pending payments",
      bookings.filter(
        (b) =>
          b.payment === "unpaid" &&
          ["confirmed", "pending", "under review"].includes(b.status),
      ).length,
      CreditCard,
      false,
    ],
    [
      "Completed sessions",
      bookings.filter((b) => b.status === "completed").length,
      Activity,
      false,
    ],
    [
      "Unreserved hours",
      Math.floor(Math.max(0, freeMinutes) / 60),
      Clock3,
      false,
    ],
    ["Remaining 15-minute slots", slots, Clock3, false],
    ["Expired tickets", expiredTickets, Ticket, false],
  ] as const;
  const filtered = bookings.filter(
    (b) => day(b.starts_at) >= start && day(b.starts_at) <= end,
  );
  const filteredPaid = payments.filter(
    (p) => day(p.created_at) >= start && day(p.created_at) <= end,
  );
  const revenueByDevice = Object.entries(
    filteredPaid.reduce<Record<string, number>>((out, p) => {
      const b = byBooking.get(p.booking_id);
      if (b) out[b.platform] = (out[b.platform] || 0) + p.amount;
      return out;
    }, {}),
  );
  const packages = Object.entries(
    filtered.reduce<Record<string, number>>((out, b) => {
      out[b.plan_name] = (out[b.plan_name] || 0) + 1;
      return out;
    }, {}),
  ).sort((a, b) => b[1] - a[1]);
  const customerCount = filtered.reduce<Record<string, number>>((out, b) => {
    out[b.email ?? b.id] = (out[b.email ?? b.id] || 0) + 1;
    return out;
  }, {});
  const has = (...sources: string[]) =>
    sources.every((source) => !unavailable.includes(source));
  const metricSource = (label: string) =>
    label === "Expenses"
      ? has("expenses")
      : label === "Net revenue"
        ? has("expenses", "payments")
        : label.includes("revenue")
          ? has("payments")
          : label === "Expired tickets"
            ? has("tickets")
            : label.includes("slots") || label.includes("hours")
              ? has("site", "reservations")
              : has("bookings");
  return (
    <div className="ops-overview">
      {!analytics && (
        <>
          <div className="ops-hero">
            <div>
              <span className="eyebrow">ESCAPE · ARENA OPERATIONS</span>
              <h2>{formatDay(today)} operations</h2>
              <p>India Standard Time</p>
              <div className="ops-health">
                <StatusPill
                  value={unavailable.length ? "limited data" : "data connected"}
                />
                <StatusPill
                  value={
                    gatewayConfigured
                      ? "gateway configured"
                      : "gateway setup required"
                  }
                />
              </div>
            </div>
            <button
              className="button"
              onClick={() => navigate("Barcode Scanner")}
            >
              <Ticket size={17} /> Scan a ticket <ArrowUpRight size={16} />
            </button>
          </div>
          <div className="ops-stats">
            {stats.map(([label, value, Icon, currency]) => (
              <article key={label} className="panel">
                <Icon size={16} />
                <span>{label}</span>
                {metricSource(label) ? (
                  <Counter value={value} currency={currency} />
                ) : (
                  <strong aria-label="Data unavailable">—</strong>
                )}
              </article>
            ))}
          </div>
        </>
      )}
      <div className="ops-insights">
        <article className="panel ops-chart">
          <div className="ops-section-head">
            <div>
              <span className="eyebrow">OPERATING TRENDS</span>
              <h3>{chartMode === "revenue" ? "Net revenue" : "Bookings"}</h3>
            </div>
            <div className="actions">
              <button
                className="button secondary"
                aria-pressed={chartMode === "revenue"}
                onClick={() => setMode("revenue")}
              >
                Revenue
              </button>
              <button
                className="button secondary"
                aria-pressed={chartMode === "bookings"}
                onClick={() => setMode("bookings")}
              >
                Bookings
              </button>
            </div>
          </div>
          <div className="custom-grid">
            <label>
              From
              <input
                type="date"
                value={start}
                onChange={(e) => e.target.value && setStart(e.target.value)}
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={end}
                onChange={(e) => e.target.value && setEnd(e.target.value)}
              />
            </label>
          </div>
          {!has(chartMode === "revenue" ? "payments" : "bookings") ? (
            <p>Trend data is temporarily unavailable.</p>
          ) : days.length ? (
            <>
              <div
                className="ops-bars"
                aria-label={chartMode}
                style={{
                  gridTemplateColumns: `repeat(${days.length}, minmax(14px,1fr))`,
                }}
              >
                {days.map((p) => (
                  <button
                    key={p.d}
                    className="ops-bar"
                    aria-pressed={p.d === point?.d}
                    title={
                      formatDay(p.d) +
                      ": " +
                      (chartMode === "revenue"
                        ? money(p.revenue)
                        : number(p.bookings))
                    }
                    aria-label={formatDay(p.d)}
                    onClick={() => setSelected(p.d)}
                  >
                    <span
                      style={{
                        height: `${Math.max(2, (Math.abs(p[chartMode]) / range) * 100)}%`,
                      }}
                    />
                    <small>
                      {days.length < 15 ? Number(p.d.slice(-2)) : ""}
                    </small>
                  </button>
                ))}
              </div>
              <p className="ops-selected">
                {point && (
                  <>
                    {formatDay(point.d)} ·{" "}
                    <strong>
                      {chartMode === "revenue"
                        ? money(point.revenue)
                        : number(point.bookings) + " bookings"}
                    </strong>
                  </>
                )}
              </p>
            </>
          ) : (
            <p>Select a valid date range.</p>
          )}
          {days.length === 93 && (
            <p>
              Chart shows the first 93 days. Export includes the selected range.
            </p>
          )}
          <button
            className="button secondary"
            disabled={!has("bookings", "payments")}
            onClick={() =>
              exportRows("escape-analytics", [
                ["Date", "Net revenue (paise)", "Bookings"],
                ...Array.from(
                  new Set([
                    ...filtered.map((b) => day(b.starts_at)),
                    ...filteredPaid.map((p) => day(p.created_at)),
                  ]),
                )
                  .sort()
                  .map((d) => [
                    d,
                    filteredPaid
                      .filter((p) => day(p.created_at) === d)
                      .reduce((s, p) => s + p.amount, 0),
                    filtered.filter((b) => day(b.starts_at) === d).length,
                  ]),
              ])
            }
          >
            Export Analytics CSV
          </button>
        </article>
        <article className="panel ops-feed">
          <span className="eyebrow">
            {analytics ? "BOOKING PERFORMANCE" : "FRONT DESK"}
          </span>
          <h3>{analytics ? "Range summary" : "Upcoming reservations"}</h3>
          {!has("bookings") ? (
            <p>Booking data is temporarily unavailable.</p>
          ) : analytics ? (
            <dl className="summary">
              <dt>Average booking value</dt>
              <dd>
                {money(
                  filtered.length
                    ? Math.round(
                        filtered.reduce((s, b) => s + b.total, 0) /
                          filtered.length,
                      )
                    : 0,
                )}
              </dd>
              <dt>Hours booked</dt>
              <dd>
                {(filtered.reduce((s, b) => s + b.minutes, 0) / 60).toFixed(1)}
              </dd>
              <dt>Payment conversion</dt>
              <dd>
                {filtered.length
                  ? Math.round(
                      (filtered.filter((b) => b.payment === "received").length /
                        filtered.length) *
                        100,
                    )
                  : 0}
                %
              </dd>
              <dt>Cancelled</dt>
              <dd>{filtered.filter((b) => b.status === "cancelled").length}</dd>
              <dt>Repeat customers</dt>
              <dd>
                {Object.values(customerCount).filter((n) => n > 1).length}
              </dd>
              <dt>Top package</dt>
              <dd>{packages[0]?.[0] ?? "—"}</dd>
              {revenueByDevice.map(([platform, revenue]) => (
                <div key={platform} className="metric-row">
                  <dt>{platform.toUpperCase()} revenue</dt>
                  <dd>{money(revenue)}</dd>
                </div>
              ))}
            </dl>
          ) : upcoming.length ? (
            upcoming.slice(0, 5).map((b) => (
              <div className="ops-feed-item" key={b.id}>
                <strong>{b.name}</strong>
                <span>{ist(b.starts_at)} IST</span>
                <small>{b.plan_name}</small>
              </div>
            ))
          ) : (
            <p>No confirmed upcoming bookings.</p>
          )}
        </article>
      </div>
      {!analytics && (
        <div className="ops-insights">
          <article className="panel ops-feed">
            <h3>Arena capacity</h3>
            {has("site", "reservations") && capacity > 0 ? (
              <>
                <progress
                  value={Math.min(reserved, capacity)}
                  max={capacity}
                  aria-label="Reserved arena capacity"
                />
                <p>
                  {Math.round((Math.min(reserved, capacity) / capacity) * 100)}%
                  reserved in the published schedule
                </p>
              </>
            ) : (
              <p>
                {has("site", "reservations")
                  ? "No future operating hours are published."
                  : "Capacity data is temporarily unavailable."}
              </p>
            )}
            <div className="actions">
              <button
                className="button secondary"
                onClick={() => navigate("Booking Calendar")}
              >
                Open calendar
              </button>
              <button
                className="button secondary"
                onClick={() => navigate("Live Sessions")}
              >
                Live sessions
              </button>
            </div>
          </article>
          <article className="panel ops-feed">
            <h3>Package popularity</h3>
            {!has("bookings") ? (
              <p>Booking data is temporarily unavailable.</p>
            ) : packages.length ? (
              packages.slice(0, 5).map(([name, count]) => (
                <div className="ops-popularity" key={name}>
                  <span>{name}</span>
                  <strong>{count}</strong>
                  <progress
                    value={count}
                    max={packages[0][1]}
                    aria-label={name + " bookings"}
                  />
                </div>
              ))
            ) : (
              <p>No bookings in the selected period.</p>
            )}
          </article>
        </div>
      )}
      {!analytics && (
        <div className="ops-insights">
          <article className="panel ops-feed">
            <h3>Recent transactions</h3>
            {!has("payments") ? (
              <p>Transaction data is temporarily unavailable.</p>
            ) : payments.length ? (
              payments.slice(0, 5).map((p, i) => (
                <div
                  className="ops-feed-item"
                  key={p.booking_id + p.created_at + i}
                >
                  <strong>{money(p.amount)}</strong>
                  <span>{ist(p.created_at)} IST</span>
                  <small>{byBooking.get(p.booking_id)?.reference}</small>
                </div>
              ))
            ) : (
              <p>No transactions yet.</p>
            )}
          </article>
          <article className="panel ops-feed">
            <h3>Activity</h3>
            {!has("audit") ? (
              <p>Audit data is temporarily unavailable.</p>
            ) : audit.length ? (
              audit.slice(0, 5).map((a) => (
                <div className="ops-feed-item" key={a.id}>
                  <strong>{a.action}</strong>
                  <span>{ist(a.created_at)} IST</span>
                  <small>{a.target}</small>
                </div>
              ))
            ) : (
              <p>No staff activity yet.</p>
            )}
          </article>
        </div>
      )}
    </div>
  );
}
