"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Download, Ticket } from "lucide-react";
import { money, ist, duration } from "../lib/content";
import { passArtwork, paymentMethod } from "../lib/payment-display";
import { StatusPill } from "./status-pill";

type Confirmed = {
  reference: string;
  name: string;
  plan_name: string;
  plan_id?: string | null;
  platform?: string;
  minutes: number;
  total: number;
  paid_amount?: number;
  base_price?: number;
  discount?: number;
  additional_charges?: number;
  payment_provider?: string;
  offline_method?: string | null;
  upi_reference?: string | null;
  starts_at: string;
  ends_at: string;
  status: string;
  payment: string;
  booking_mode?: string;
};
const celebrated = new Set<string>();

export function BookingSchedule({ booking }: { booking: Confirmed }) {
  const rental = booking.booking_mode === "rental";
  return (
    <div className="pass-schedule">
      <div>
        <small>{rental ? "Pickup" : "Session starts"}</small>
        <strong>{ist(booking.starts_at)} IST</strong>
      </div>
      <div>
        <small>{rental ? "Expected return" : "Session ends"}</small>
        <strong>{ist(booking.ends_at)} IST</strong>
      </div>
    </div>
  );
}

export function BookingConfirmation({
  booking,
  trackingKey,
  invoice,
  children,
}: {
  booking: Confirmed;
  trackingKey: string;
  invoice: () => void;
  children: React.ReactNode;
}) {
  const [celebrate, setCelebrate] = useState(false);
  useEffect(() => {
    if (celebrated.has(booking.reference)) return;
    if (celebrated.size >= 40)
      celebrated.delete(celebrated.values().next().value!);
    celebrated.add(booking.reference);
    setCelebrate(true);
  }, [booking.reference]);
  const free = booking.total === 0;
  const track = "/track#" + trackingKey;
  return (
    <section
      className={"confirmation-experience" + (celebrate ? " celebrate" : "")}
      aria-labelledby="booking-confirmed"
    >
      <div className="confirmation-banner">
        <div className="success-emblem" aria-hidden="true">
          <Check size={33} strokeWidth={3} />
          {Array.from({ length: 9 }, (_, i) => (
            <i
              key={i}
              style={
                {
                  "--arc": i * 40 + "deg",
                  "--distance": 55 + (i % 3) * 14 + "px",
                } as React.CSSProperties
              }
            />
          ))}
        </div>
        <div>
          <p className="eyebrow">
            {free ? "NO PAYMENT REQUIRED" : "PAYMENT CONFIRMED"}
          </p>
          <h2 id="booking-confirmed" tabIndex={-1}>
            Booking confirmed
          </h2>
          <p>
            {booking.booking_mode === "rental"
              ? "Your PS5 is reserved for pickup."
              : "Your gaming slot is reserved."}
          </p>
        </div>
      </div>
      <div className="confirmation-grid">
        <article className="experience-pass">
          <div className="pass-art">
            <img
              src={passArtwork(booking.plan_id, booking.platform)}
              alt=""
              width={640}
              height={360}
            />
          </div>
          <div className="pass-body">
            <div className="pass-reference">
              <span>Booking reference</span>
              <strong>{booking.reference}</strong>
            </div>
            <h3>{booking.plan_name}</h3>
            <p>
              {booking.name} · {duration(booking.minutes)} ·{" "}
              {booking.booking_mode === "rental"
                ? "Take-home rental"
                : "In-arena session"}
            </p>
            <div className="actions">
              <StatusPill value={booking.status} />
              <StatusPill
                value={free ? "no payment required" : booking.payment}
              />
            </div>
            <BookingSchedule booking={booking} />
          </div>
        </article>
        <aside className="receipt-actions">
          <dl className="receipt-totals">
            <dt>{free ? "Final amount" : "Amount paid"}</dt>
            <dd className="payment-total">
              {money(booking.paid_amount ?? booking.total)}
            </dd>
            <dt>{paymentMethod(booking)}</dt>
            <dd />
            {booking.base_price != null && (
              <>
                <dt>Package price</dt>
                <dd>{money(booking.base_price)}</dd>
              </>
            )}
            {Boolean(booking.discount) && (
              <>
                <dt>
                  {free && booking.discount === booking.base_price
                    ? "100% discount"
                    : "Discount"}
                </dt>
                <dd>−{money(booking.discount!)}</dd>
              </>
            )}
            {Boolean(booking.additional_charges) && (
              <>
                <dt>Additional charges</dt>
                <dd>{money(booking.additional_charges!)}</dd>
              </>
            )}
          </dl>
          <div className="receipt-buttons">
            <Link className="button" href={track}>
              {" "}
              <Ticket size={18} /> View Gaming Ticket <ArrowUpRight size={16} />
            </Link>
            <button className="button secondary" onClick={invoice}>
              <Download size={17} /> Download Invoice
            </button>
            <Link className="text-link" href={track}>
              Track Booking
            </Link>
          </div>
        </aside>
      </div>
      <div className="confirmation-footer">
        {children}
        <div className="actions">
          <Link className="text-link" href="/contact">
            Contact Escape
          </Link>
          <Link className="text-link" href="/">
            Return Home
          </Link>
        </div>
      </div>
    </section>
  );
}
