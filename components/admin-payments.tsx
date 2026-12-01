"use client";
import { useState } from "react";
import { StatusPill } from "./status-pill";
import { ist, money } from "../lib/content";
export type GatewayRow = {
  order_id: string;
  booking_id: string;
  amount: number;
  payable_amount?: number | null;
  state: string;
  created_at: string;
  expires_at: string;
  transaction_ref?: string;
  verified_at?: string;
  review_reason?: string;
  review_resolution?: string;
  method?: string;
  purpose?: string;
};
type BookingPayment = {
  id: string;
  reference: string;
  name: string;
  total: number;
  status: string;
  payment: string;
  payment_provider?: string;
  upi_state?: string;
  upi_reference?: string;
  created_at: string;
};
export function AdminPayments({
  rows,
  bookings,
  refresh,
  reconcile,
  resolve,
  open,
  exportRows,
  busy,
}: {
  rows: GatewayRow[];
  bookings: BookingPayment[];
  refresh: () => void;
  reconcile: (id: string) => void;
  resolve: (id: string, note: string) => void;
  open: (id: string) => void;
  exportRows: (name: string, rows: (string | number)[][]) => void;
  busy: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [pageIndex, setPageIndex] = useState(0);
  const byId = new Map(bookings.map((b) => [b.id, b]));
  const withOrder = new Set(rows.map((r) => r.booking_id));
  const entries = [
    ...rows.map((r) => ({
      order: r.order_id,
      id: r.booking_id,
      ref: byId.get(r.booking_id)?.reference || "",
      name: byId.get(r.booking_id)?.name || "",
      state:
        r.purpose !== "extension" &&
        byId.get(r.booking_id)?.payment === "refunded"
          ? "refunded"
          : r.state === "pending" && Date.parse(r.expires_at) < Date.now()
            ? "expired"
            : r.state,
      amount: r.amount,
      payable: r.payable_amount ?? r.amount,
      method: r.method || "gateway",
      utr: r.transaction_ref || "",
      at: r.verified_at || r.created_at,
      review: [
        r.review_reason,
        r.review_resolution ? "Staff: " + r.review_resolution : "",
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    ...bookings
      .filter((b) => !withOrder.has(b.id))
      .map((b) => ({
        order: "",
        id: b.id,
        ref: b.reference,
        name: b.name,
        state:
          b.payment === "refunded"
            ? "refunded"
            : b.payment === "received"
              ? "verified"
              : b.status === "expired"
                ? b.payment_provider === "famgateway"
                  ? "failed"
                  : "expired"
                : ["cancelled", "rejected", "no-show"].includes(b.status)
                  ? "cancelled"
                  : "pending",
        amount: b.total,
        payable: null,
        method: b.payment_provider === "famgateway" ? "gateway" : "manual",
        utr: b.upi_reference || "",
        at: b.created_at,
        review: "",
      })),
  ].filter(
    (r) =>
      (!filter || r.state === filter) &&
      [r.name, r.ref, r.order, r.utr]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const pageSize = 40;
  const pageCount = Math.max(1, Math.ceil(entries.length / pageSize));
  const page = Math.min(pageCount - 1, pageIndex);
  const displayed = entries.slice(page * pageSize, (page + 1) * pageSize);
  const columns = [
    "Booking",
    "Customer",
    "Gateway order",
    "Invoice amount",
    "UPI amount",
    "Status",
    "UTR",
    "Date (IST)",
    "Method",
    "Review",
  ];
  return (
    <section className="panel admin-payments">
      <div className="ops-section-head">
        <div>
          <span className="eyebrow">PAYMENTS AND RECONCILIATION</span>
          <h2>Payment activity</h2>
        </div>
        <button className="button secondary" onClick={refresh}>
          Refresh
        </button>
      </div>
      <div className="filters">
        <input
          aria-label="Search payments"
          placeholder="Find by name, booking, order or UTR"
          value={query}
          onChange={(e) => {
            setPageIndex(0);
            setQuery(e.target.value);
          }}
        />
        <select
          aria-label="Payment status"
          value={filter}
          onChange={(e) => {
            setPageIndex(0);
            setFilter(e.target.value);
          }}
        >
          <option value="">All payment statuses</option>
          {[
            "verified",
            "pending",
            "failed",
            "expired",
            "refunded",
            "review",
            "cancelled",
          ].map((status) => (
            <option key={status}>{status}</option>
          ))}
        </select>
        <button
          className="button secondary"
          onClick={() =>
            exportRows("escape-payments", [
              columns,
              ...entries.map((r) => [
                r.ref,
                r.name,
                r.order,
                r.amount / 100,
                r.payable === null ? "" : r.payable / 100,
                r.state,
                r.utr,
                ist(r.at),
                r.method,
                r.review,
              ]),
            ])
          }
        >
          Export CSV
        </button>
      </div>
      <div className="table">
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c}>{c}</th>
              ))}
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {displayed.map((r) => (
              <tr key={r.order || r.id}>
                <td>{r.ref}</td>
                <td>{r.name}</td>
                <td>{r.order || "—"}</td>
                <td>{money(r.amount)}</td>
                <td>{r.payable === null ? "—" : money(r.payable)}</td>
                <td>
                  <StatusPill value={r.state} />
                </td>
                <td>{r.utr || "—"}</td>
                <td>{ist(r.at)}</td>
                <td>{r.method}</td>
                <td>{r.review || "—"}</td>
                <td>
                  <button className="text-link" onClick={() => open(r.id)}>
                    Booking
                  </button>
                  {r.order && r.state === "review" && (
                    <button
                      className="text-link"
                      disabled={busy}
                      onClick={() => {
                        const note = window.prompt(
                          "Record the external outcome or refund reference",
                        );
                        if (note) resolve(r.order, note);
                      }}
                    >
                      Record outcome
                    </button>
                  )}
                  {r.order && ["pending", "expired"].includes(r.state) && (
                    <button
                      className="text-link"
                      disabled={busy}
                      onClick={() => reconcile(r.order)}
                    >
                      Check provider
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!entries.length && <p>No matching payment records.</p>}
      {pageCount > 1 && (
        <div className="table-pages">
          <span>
            {page * pageSize + 1}–
            {Math.min(entries.length, (page + 1) * pageSize)} of{" "}
            {entries.length} payments
          </span>
          <button
            className="button secondary"
            disabled={page === 0}
            onClick={() => setPageIndex(page - 1)}
          >
            Previous
          </button>
          <button
            className="button secondary"
            disabled={page + 1 === pageCount}
            onClick={() => setPageIndex(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
