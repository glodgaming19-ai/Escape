"use client";

import { useEffect, useState } from "react";
import { rentalStatus } from "../lib/availability";
import { duration, ist } from "../lib/content";
import { RentalTimeFields } from "./rental-times";

export type RentalBooking = {
  id: string;
  starts_at: string;
  ends_at: string;
  minutes: number;
  status: string;
  payment: string;
  rental_collected_at?: string | null;
  rental_returned_at?: string | null;
};

export function AdminRental({
  booking,
  busy,
  action,
}: {
  booking: RentalBooking;
  busy: boolean;
  action: (transition: "ready" | "collect" | "return") => void;
}) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const status = rentalStatus(booking, now);
  const collected = Boolean(
    booking.rental_collected_at && !booking.rental_returned_at,
  );
  const until = Date.parse(booking.ends_at) - now;
  const paid =
    booking.payment === "received" &&
    ["confirmed", "ready", "rescheduled"].includes(booking.status);
  const timePassed = duration(Math.max(1, Math.ceil(Math.abs(until) / 60000)));
  function confirmAction(
    transition: "ready" | "collect" | "return",
    prompt: string,
  ) {
    if (window.confirm(prompt)) action(transition);
  }
  return (
    <section className="panel stack">
      <h3>Take-home PS5 rental</h3>
      <strong>{status}</strong>
      <dl className="summary">
        <RentalTimeFields
          start={booking.starts_at}
          end={booking.ends_at}
          minutes={booking.minutes}
        />
        {booking.rental_collected_at && (
          <>
            <dt>Actual pickup (IST)</dt>
            <dd>{ist(booking.rental_collected_at)}</dd>
          </>
        )}
        {booking.rental_returned_at && (
          <>
            <dt>Actual return (IST)</dt>
            <dd>{ist(booking.rental_returned_at)}</dd>
          </>
        )}
        {collected && (
          <>
            <dt>{until <= 0 ? "Overdue by" : "Remaining rental time"}</dt>
            <dd>{timePassed}</dd>
          </>
        )}
      </dl>
      {collected && until <= 0 && (
        <p role="alert" className="error">
          This PS5 remains unavailable until staff confirm its physical return.
          Review upcoming PS5 bookings for conflicts.
        </p>
      )}
      {paid && (
        <div className="actions">
          {!collected && booking.status !== "ready" && until > 0 && (
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() =>
                confirmAction("ready", "Mark this rental ready for pickup?")
              }
            >
              Mark Ready for Pickup
            </button>
          )}
          {!collected && now >= Date.parse(booking.starts_at) && until > 0 && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() =>
                confirmAction(
                  "collect",
                  "Confirm the customer has physically collected the PS5 and redeem their pickup ticket?",
                )
              }
            >
              Confirm Physical Handover
            </button>
          )}
          {collected && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() =>
                confirmAction(
                  "return",
                  "Confirm the PS5 was physically returned and can be booked again?",
                )
              }
            >
              Confirm Physical Return
            </button>
          )}
        </div>
      )}
    </section>
  );
}
