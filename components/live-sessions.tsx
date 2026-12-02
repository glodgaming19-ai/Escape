"use client";
import { StatusPill } from "./status-pill";
import { useEffect, useState } from "react";
import { Activity, Clock3 } from "lucide-react";
import { duration, money, ist, planTotal, type Plan } from "../lib/content";
export type LiveBooking = {
  id: string;
  name: string;
  reference: string;
  platform: string;
  plan_name: string;
  minutes: number;
  session_start?: string;
  session_end?: string;
  session_paused_at?: string | null;
  status: string;
};
export function LiveSessions({
  bookings,
  busy,
  action,
  open,
  packages,
  offer,
}: {
  bookings: LiveBooking[];
  busy: boolean;
  action: (
    id: string,
    change: string,
    detail?: { minutes?: number; note?: string },
  ) => void;
  open: (id: string) => void;
  packages: Plan[];
  offer: (id: string, plan: string) => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const active = bookings.filter(
    (b) => b.status === "started" && b.session_end && b.session_start,
  );
  return (
    <section className="live-panel">
      <h2>
        <Activity size={20} /> Active gaming sessions
      </h2>
      {!active.length && (
        <p className="panel">
          No active sessions. Start the next booking from Barcode Scanner.
        </p>
      )}
      {active.map((b) => {
        const paused = Boolean(b.session_paused_at);
        const left = Math.max(
          0,
          Math.ceil(
            (Date.parse(b.session_end!) -
              (paused ? Date.parse(b.session_paused_at!) : now)) /
              1000,
          ),
        );
        const clock = [
          Math.floor(left / 3600),
          Math.floor(left / 60) % 60,
          left % 60,
        ]
          .map((n) => String(n).padStart(2, "0"))
          .join(":");
        return (
          <article
            key={b.id}
            className={
              "panel live-card " + (left <= 300 && !paused ? "urgent" : "")
            }
          >
            <span className="eyebrow">
              <StatusPill
                value={paused ? "paused" : left <= 60 ? "finishing" : "started"}
              />
              {b.platform.toUpperCase()}
            </span>
            <h3>
              {b.name} · {b.plan_name}
            </h3>
            <p>
              {b.reference} · Started {ist(b.session_start!)} IST
            </p>
            <div className="live-clock">
              <span
                className="live-orbit"
                aria-hidden="true"
                style={
                  {
                    "--remaining":
                      Math.min(
                        100,
                        (left / Math.max(1, b.minutes * 60)) * 100,
                      ) + "%",
                  } as React.CSSProperties
                }
              />
              <Clock3 size={24} />
              <strong>{clock}</strong>
            </div>
            <p>Expected end {ist(b.session_end!)} IST</p>
            <progress
              aria-label="Remaining gaming time"
              max={b.minutes * 60}
              value={Math.min(left, b.minutes * 60)}
            />
            <div className="actions">
              <button
                className="button"
                disabled={busy}
                onClick={() => action(b.id, paused ? "resume" : "pause")}
              >
                {paused ? "Resume" : "Pause"}
              </button>
              <button
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  if (confirm("End the gaming session now?"))
                    action(b.id, "complete");
                }}
              >
                End Session
              </button>
              <button className="button secondary" onClick={() => open(b.id)}>
                Booking Details
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                offer(
                  b.id,
                  String(new FormData(e.currentTarget).get("extension")),
                );
              }}
            >
              <label>
                Paid extension package
                <select name="extension" required defaultValue="">
                  <option value="">Select a package</option>
                  {packages
                    .filter(
                      (p) =>
                        p.active &&
                        p.platform === b.platform &&
                        p.minutes < 1440 &&
                        planTotal(p) > 0,
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {duration(p.minutes)} · {money(planTotal(p))}
                      </option>
                    ))}
                </select>
              </label>
              <button className="button secondary" disabled={busy || paused}>
                Create Private Payment Link
              </button>
            </form>
            <div className="custom-grid">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  action(b.id, "complimentary", {
                    minutes: Number(f.get("minutes")),
                  });
                }}
              >
                <label>
                  Complimentary minutes
                  <input
                    name="minutes"
                    type="number"
                    min="1"
                    max="120"
                    required
                    defaultValue="15"
                  />
                </label>
                <button className="button secondary" disabled={busy || paused}>
                  Add Time
                </button>
              </form>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = e.currentTarget;
                  const f = new FormData(form);
                  action(b.id, "interruption", { note: String(f.get("note")) });
                  form.reset();
                }}
              >
                <label>
                  Interruption note
                  <input name="note" minLength={3} maxLength={400} required />
                </label>
                <button className="button secondary" disabled={busy}>
                  Record Interruption
                </button>
              </form>
            </div>
          </article>
        );
      })}
    </section>
  );
}
