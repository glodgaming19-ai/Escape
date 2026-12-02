"use client";

import { useEffect, useState } from "react";
import { Download, ScanLine, Clock3 } from "lucide-react";
import { ist, money } from "../lib/content";
import { StatusPill } from "./status-pill";

type RecordData = {
  tracking?: string;
  total?: number;
  payment?: string;
  gatewayOrders?: {
    order_id: string;
    state: string;
    transaction_ref?: string;
    method?: string;
    purpose?: string;
    review_reason?: string;
  }[];

  actualMethod?: string;
  deliveries?: {
    channel: "email" | "whatsapp";
    state: string;
    attempts: number;
    last_attempt_at?: string;
    sent_at?: string;
    failure_reason?: string;
    provider_http_status?: number;
    first_attempt_at?: string;
  }[];
  deliveryPreference?: "email" | "whatsapp" | "both";
  deliveryCapabilities?: { email: boolean; whatsapp: boolean };

  history?: { id: number; status: string; created_at: string }[];
  activity?: { id: number; action: string; created_at: string }[];
  notesActivity?: { id: number; action: string; created_at: string }[];
  ledger?: { id: number; amount: number; created_at: string }[];
  ticket?: {
    invoice_number: string;
    expires_at: string;
    redeemed_at: string | null;
  }[];
  unavailable?: string[];
};

export function BookingRecord({
  id,
  revision,
  transaction,
}: {
  id: string;
  revision?: string;
  transaction?: string;
}) {
  const [record, setRecord] = useState<RecordData>();
  const [barcode, setBarcode] = useState("");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const url = "/api/admin?booking=" + id;
  useEffect(() => {
    const abort = new AbortController();
    setError("");
    fetch(url, { cache: "no-store", signal: abort.signal })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw Error("Could not read the booking record.");
        setRecord(result);
      })
      .catch(() => {
        if (!abort.signal.aborted)
          setError("Could not read the booking record. Try again.");
      });
    return () => abort.abort();
  }, [url, revision, refresh]);
  async function preview() {
    setError("");
    try {
      const res = await fetch(url + "&document=ticket", { cache: "no-store" });
      const result = await res.json();
      if (!res.ok) throw Error(result.error);
      setBarcode(result.barcode);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }
  async function retryDelivery() {
    if (!confirm("Retry the failed ticket email?")) return;
    const response = await fetch("/api/admin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "retry ticket email",
        id,
        confirmed: true,
      }),
    });
    if (!response.ok) setError((await response.json()).error);
    else setRefresh((i) => i + 1);
  }
  const received = record?.ledger?.reduce((sum, p) => sum + p.amount, 0) ?? 0;
  const [checking, setChecking] = useState(false);
  const [queued, setQueued] = useState(false);
  async function checkGateway(order: string) {
    setChecking(true);
    setError("");
    try {
      const r = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reconcile", order }),
      });
      if (!r.ok) throw Error((await r.json()).error);
      setRefresh((count) => count + 1);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setChecking(false);
    }
  }
  const ticket = record?.ticket?.[0];
  const activity = [
    ...(record?.activity ?? []),
    ...(record?.notesActivity ?? []),
  ]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, 20);
  return (
    <section className="drawer-record">
      <h3>Payment and activity</h3>
      {error && (
        <p role="alert" className="error">
          {error}{" "}
          <button
            className="text-link"
            onClick={() => setRefresh((i) => i + 1)}
          >
            Retry
          </button>
        </p>
      )}
      {!record && !error && <p role="status">Loading booking history…</p>}
      {record?.unavailable?.length ? (
        <p>
          Some booking records are unavailable.{" "}
          <button
            className="text-link"
            onClick={() => setRefresh((i) => i + 1)}
          >
            Retry
          </button>
        </p>
      ) : null}
      {record?.total !== undefined && (
        <p>
          Total {money(record.total)} · Net received {money(received)}
          {record.payment === "unpaid" &&
            " · Outstanding " + money(Math.max(0, record.total - received))}
        </p>
      )}
      {record?.gatewayOrders?.map((order) => (
        <div className="record-row" key={order.order_id}>
          <strong>{order.order_id}</strong>
          <StatusPill value={order.state} />
          {order.method && <small>{order.method}</small>}
          {order.transaction_ref && <small>UTR {order.transaction_ref}</small>}
          {order.review_reason && <small>{order.review_reason}</small>}
          {["pending", "expired"].includes(order.state) && (
            <button
              className="text-link"
              disabled={checking}
              onClick={() => void checkGateway(order.order_id)}
            >
              Check gateway
            </button>
          )}
        </div>
      ))}
      {record?.actualMethod && (
        <p>
          Payment method:{" "}
          <StatusPill
            value={
              record.actualMethod === "upi" ? "Direct UPI" : record.actualMethod
            }
          />
        </p>
      )}
      {record?.tracking && (
        <div className="actions">
          <button
            className="button secondary"
            onClick={() =>
              void navigator.clipboard
                .writeText(location.origin + record.tracking)
                .catch(() => setError("Could not copy the tracking link."))
            }
          >
            Copy private link
          </button>
          <a
            className="button secondary"
            href={
              "https://wa.me/?text=" +
              encodeURIComponent(location.origin + record.tracking)
            }
            target="_blank"
            rel="noreferrer"
          >
            Open WhatsApp composer
          </a>
        </div>
      )}
      <h3>Ticket delivery</h3>
      {record && !record.deliveryPreference && (
        <p>In-person delivery selected.</p>
      )}
      {record &&
        (["email", "whatsapp"] as const)
          .filter(
            (channel) =>
              [channel, "both"].includes(record.deliveryPreference ?? "") ||
              record.deliveries?.some((item) => item.channel === channel),
          )
          .map((channel) => {
            const item = record.deliveries?.find(
              (row) => row.channel === channel,
            );
            return (
              <p key={channel}>
                {channel === "email" ? "Email" : "WhatsApp"} ·{" "}
                <StatusPill
                  value={
                    item?.state === "sent"
                      ? "accepted by provider"
                      : record.deliveryCapabilities?.[channel]
                        ? (item?.state ?? "not queued")
                        : "not configured"
                  }
                />
                {item && " · " + item.attempts + " attempts"}
                {item?.last_attempt_at &&
                  " · Last attempt " + ist(item.last_attempt_at) + " IST"}
                {item?.sent_at && " · Accepted " + ist(item.sent_at) + " IST"}
                {item?.provider_http_status &&
                  " · HTTP " + item.provider_http_status}
                {item?.failure_reason && (
                  <small> · {item.failure_reason}</small>
                )}
                {channel === "email" &&
                  item?.state === "failed" &&
                  item.attempts <= 3 &&
                  item.first_attempt_at &&
                  Date.now() - Date.parse(item.first_attempt_at) <
                    23 * 60 * 60 * 1000 &&
                  record.deliveryCapabilities?.email && (
                    <button
                      className="text-link"
                      onClick={() => void retryDelivery()}
                    >
                      Retry email
                    </button>
                  )}
              </p>
            );
          })}
      {record?.tracking && (
        <small>
          Opening WhatsApp prepares a message. Review the recipient and send it
          yourself.
        </small>
      )}
      {record?.payment === "received" &&
        ticket &&
        !ticket.redeemed_at &&
        Date.parse(ticket.expires_at) > Date.now() && (
          <details>
            <summary>Add a consented delivery channel</summary>
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                const f = new FormData(event.currentTarget);
                setError("");
                setQueued(false);
                setChecking(true);
                try {
                  const response = await fetch("/api/admin", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      action: "add ticket delivery",
                      id,
                      channel: f.get("channel"),
                      recipient: f.get("recipient"),
                      confirmed: f.get("consent") === "on",
                    }),
                  });
                  const data = await response.json();
                  if (!response.ok) throw Error(data.error);
                  setQueued(true);
                  setRefresh((n) => n + 1);
                } catch (failure) {
                  setError((failure as Error).message);
                } finally {
                  setChecking(false);
                }
              }}
            >
              <label>
                New channel
                <select name="channel">
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </label>
              <label>
                Recipient email or Indian mobile number
                <input name="recipient" required maxLength={254} />
              </label>
              <label className="check">
                <input name="consent" type="checkbox" required />
                The recipient agreed to receive their private ticket.
              </label>
              <button className="button secondary" disabled={checking}>
                Queue delivery
              </button>
              {queued && (
                <p role="status">
                  Delivery queued. Refresh the booking to see the provider
                  result.
                </p>
              )}
            </form>
          </details>
        )}
      {transaction && (
        <p>
          UPI transaction reference <strong>{transaction}</strong>
        </p>
      )}
      {record?.ledger?.map((p) => (
        <div className="record-row" key={p.id}>
          <StatusPill value={p.amount < 0 ? "refunded" : "paid"} />
          <strong>{money(p.amount)}</strong>
          <small>{ist(p.created_at)} IST</small>
        </div>
      ))}
      {ticket && (
        <div className="record-ticket">
          <p>
            {ticket.invoice_number} ·{" "}
            {ticket.redeemed_at
              ? "Redeemed"
              : "Valid through " + ist(ticket.expires_at) + " IST"}
          </p>
          <div className="actions">
            <a className="button secondary" href={url + "&document=invoice"}>
              <Download size={16} /> Download invoice
            </a>
            {!ticket.redeemed_at &&
              Date.parse(ticket.expires_at) > Date.now() && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => void preview()}
                >
                  <ScanLine size={16} /> Preview ticket
                </button>
              )}
          </div>
          {ticket &&
            !ticket.redeemed_at &&
            record?.payment === "received" &&
            Date.parse(ticket.expires_at) > Date.now() && (
              <a className="text-link" href={url + "&document=ticket-pdf"}>
                Download gaming pass PDF
              </a>
            )}
          {barcode && (
            <a
              className="button secondary"
              download="escape-ticket.png"
              href={barcode}
            >
              Download ticket barcode
            </a>
          )}
          {barcode && (
            <img
              src={barcode}
              alt="Gaming ticket barcode"
              width={390}
              height={56}
            />
          )}
        </div>
      )}
      {record && (
        <details open className="record-history">
          <summary>Booking timeline</summary>
          {record.history?.length ? (
            record.history.map((entry) => (
              <div className="record-row" key={entry.id}>
                <Clock3 size={14} />
                <StatusPill value={entry.status} />
                <small>{ist(entry.created_at)} IST</small>
              </div>
            ))
          ) : (
            <p>No booking history available.</p>
          )}
        </details>
      )}
      {!!activity.length && (
        <details className="record-history">
          <summary>Staff activity</summary>
          {activity.map((entry) => (
            <div className="record-row" key={entry.id}>
              <strong>{entry.action}</strong>
              <small>{ist(entry.created_at)} IST</small>
            </div>
          ))}
        </details>
      )}
    </section>
  );
}
