"use client";

import { useEffect, useState } from "react";
import { Download, ScanLine, Clock3 } from "lucide-react";
import { ist, money } from "../lib/content";
import { StatusPill } from "./status-pill";

type RecordData = {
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
