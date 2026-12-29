"use client";
import { SlotSearch } from "./slot-search";

import { useEffect, useState } from "react";
import {
  availabilityMessage,
  hoursLabel,
  nextSlotLabel,
  type Availability,
  type Slot,
} from "../lib/availability";
import { RentalTimeFields } from "./rental-times";
import { ist, money, planTotal, settings, type Plan } from "../lib/content";
import { contactRequired } from "../lib/booking-promo";
import { phone } from "../lib/customer-details";

type Created = {
  id: string;
  tracking: string;
  reference: string;
  paid: boolean;
  checkoutError?: string;
  operationId?: string;
};
const indianDate = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
const timeLabel = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));

export function ManualBooking({
  packages,
  config,
  refresh,
}: {
  packages: Plan[];
  config: typeof settings;
  refresh: () => void;
}) {
  const active = packages.filter((p) => p.active);
  const [packageId, setPackageId] = useState(active[0]?.id ?? "");
  const [day, setDay] = useState("");
  const [customTime, setCustomTime] = useState<string>();
  const [minutes, setMinutes] = useState("");
  const [slots, setSlots] = useState<Slot[]>([]);
  const [start, setStart] = useState("");
  const [method, setMethod] = useState("later");
  const [delivery, setDelivery] = useState("in_person");
  const [mobile, setMobile] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [discount, setDiscount] = useState("");
  const [extra, setExtra] = useState("");
  const [received, setReceived] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshCount, setRefreshCount] = useState(0);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availability, setAvailability] = useState<Availability>();
  const [nextDate, setNextDate] = useState<Availability | null>(null);
  const [override, setOverride] = useState(false);
  const [error, setError] = useState<{
    field?: string;
    error: string;
    operationId?: string;
  }>();
  const [created, setCreated] = useState<Created>();
  const [barcode, setBarcode] = useState("");
  const [copied, setCopied] = useState(false);
  const plan = active.find((p) => p.id === packageId);
  const rental = plan?.booking_mode === "rental";
  const periodStart = (rental ? config.rental?.start : null) ?? config.start;
  const requestKey = JSON.stringify([packageId, day, minutes, customTime, override, refreshCount]);
  const [resolvedKey, setResolvedKey] = useState("");
  const current = requestKey === resolvedKey;
  const usableSlots = current ? slots : [];
  const checking = Boolean(packageId && customTime !== "" && (!minutes || Number(minutes) >= 1 && Number(minutes) <= 1440) && (!current || loading));
  const slot = usableSlots.find((s) => s.starts_at === start);
  const total =
    (slot?.total ?? (plan ? planTotal(plan) : 0)) -
    Math.round(Number(discount) * 100) +
    Math.round(Number(extra) * 100);
  const fullPayment = ["cash", "upi", "other"].includes(method);
  const withEmail = delivery === "email" || delivery === "both";
  const withWhatsApp = delivery === "whatsapp" || delivery === "both";

  useEffect(() => {
    if (
      !packageId ||
      customTime === "" ||
      (minutes && !(Number(minutes) >= 1 && Number(minutes) <= 1440))
    )
      return;
    let request: AbortController | undefined;
    async function loadSlots() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      setLoading(true);
      setAvailabilityError("");
      try {
        const q = new URLSearchParams({
          manualSlots: "",
          plan: packageId,
        });
        if (day) q.set("day", day);
        if (minutes && !rental) q.set("minutes", minutes);
        if (override) q.set("override", "true");
        if (customTime) q.set("time", customTime);
        const response = await fetch("/api/admin?" + q, {
          signal: controller.signal,
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        if (controller.signal.aborted) return;
        setNextDate(data.next ?? null);
        setResolvedKey(requestKey);
        if (!day) {
          setDay(
            data.next?.day ??
              (periodStart > indianDate() ? periodStart : indianDate()),
          );
          return;
        }
        setAvailability(data);
        setSlots(data.slots);
        setStart((previous) =>
          customTime
            ? (data.slots[0]?.starts_at ?? "")
            : data.slots.some((item: Slot) => item.starts_at === previous)
              ? previous
              : "",
        );
      } catch {
        if (!controller.signal.aborted) {
          setResolvedKey(requestKey);
          setAvailability(undefined);
          setNextDate(null);
          setAvailabilityError(
            "Live availability could not be checked. Refresh to try again.",
          );
          setSlots([]);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadSlots();
    const timer = setInterval(loadSlots, 25000);
    return () => {
      clearInterval(timer);
      request?.abort();
    };
  }, [
    day,
    minutes,
    packageId,
    refreshCount,
    customTime,
    override,
    periodStart,
    rental,
    requestKey,
  ]);

  const fieldError = (name: string) =>
    error?.field === name && (
      <small className="error" role="alert">
        {error.error}
      </small>
    );
  const normalize = (value: string, change: (n: string) => void) => {
    const normalized = phone.safeParse(value);
    if (normalized.success) change(normalized.data);
  };
  const documents = created
    ? "/api/admin?booking=" + created.id + "&document="
    : "";
  return (
    <details className="panel">
      <summary>Create a manual booking</summary>
      {created ? (
        <section className="stack">
          <h3>
            {created.checkoutError
              ? "Booking created. Checkout needs attention."
              : "Booking created"}
          </h3>
          <p>{created.reference}</p>
          {created.checkoutError && (
            <p className="error" role="alert">
              {created.checkoutError} Operation ID {created.operationId}
            </p>
          )}
          <label>
            Private tracking link
            <input readOnly value={window.location.origin + created.tracking} />
          </label>
          <div className="actions">
            <a
              className="button"
              href={created.tracking}
              target="_blank"
              rel="noreferrer"
            >
              {method === "famgateway"
                ? "Open Checkout"
                : "Open Private Tracking"}
            </a>
            <button
              className="button secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    window.location.origin + created.tracking,
                  );
                  setCopied(true);
                } catch {
                  setError({
                    error: "Select the tracking link and copy it manually.",
                  });
                }
              }}
            >
              {copied ? "Tracking link copied" : "Copy Tracking Link"}
            </button>
            {created.paid && (
              <>
                <a className="button secondary" href={documents + "invoice"}>
                  Download Invoice
                </a>
                <button
                  className="button secondary"
                  onClick={async () => {
                    try {
                      const response = await fetch(documents + "ticket");
                      const result = await response.json();
                      if (!response.ok) throw Error(result.error);
                      setBarcode(result.barcode);
                    } catch {
                      setError({ error: "The ticket could not be loaded." });
                    }
                  }}
                >
                  Show Ticket Barcode
                </button>
              </>
            )}
            <button
              className="button secondary"
              onClick={() => {
                setCreated(undefined);
                setBarcode("");
                setCopied(false);
                setError(undefined);
                setMobile("");
                setWhatsapp("");
                setReceived(undefined);
                setRefreshCount((n) => n + 1);
              }}
            >
              Create Another Booking
            </button>
          </div>
          {error && (
            <p className="error" role="alert">
              {error.error}
            </p>
          )}
          {barcode && (
            <div className="stack">
              <img
                className="manual-ticket-preview"
                src={barcode}
                alt="Booking ticket barcode"
              />
              <a
                className="button secondary"
                download={created.reference + "-ticket.png"}
                href={barcode}
              >
                Download Ticket Barcode
              </a>
            </div>
          )}
        </section>
      ) : (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!slot || saving) return;
            const f = new FormData(event.currentTarget);
            if (!mobile.trim() && !String(f.get("email") ?? "").trim()) {
              setError({ field: "contact", error: contactRequired });
              event.currentTarget
                .querySelector<HTMLInputElement>("[name=phone]")
                ?.focus();
              return;
            }
            if (
              override &&
              !window.confirm(
                "Confirm the schedule override. Existing equipment reservations still apply.",
              )
            )
              return;
            if (
              (fullPayment || method === "complimentary") &&
              !window.confirm(
                "Confirm the payment details and create this booking?",
              )
            )
              return;
            setError(undefined);
            setSaving(true);
            try {
              const response = await fetch("/api/admin", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "manual",
                  name: f.get("name"),
                  email: f.get("email") || undefined,
                  phone: mobile || null,
                  whatsapp: whatsapp || null,
                  deliveryConsent: f.get("deliveryConsent") === "on",
                  delivery,
                  method,
                  received: fullPayment
                    ? Math.round(Number(received ?? total / 100) * 100)
                    : undefined,
                  expected: total,
                  minutes: minutes && !rental ? Number(minutes) : undefined,
                  overrideReason: override
                    ? f.get("overrideReason")
                    : undefined,
                  overrideConfirmed: override ? true : undefined,
                  discount: Math.round(Number(discount) * 100),
                  extra: Math.round(Number(extra) * 100),
                  utr: f.get("utr") || undefined,
                  instagram: f.get("instagram") || undefined,
                  notes: f.get("notes"),
                  internal: f.get("internal"),
                  paymentNote: f.get("paymentNote") || undefined,
                  plan: packageId,
                  start,
                  eligible: f.get("eligible") === "on",
                }),
              });
              const result = await response.json();
              if (!response.ok) {
                setError(result);
                return;
              }
              setCreated(result);
              refresh();
            } catch {
              setError({
                error:
                  "Could not verify the booking result. Check the booking list before submitting again.",
              });
            } finally {
              setSaving(false);
            }
          }}
        >
          <fieldset className="desk-section">
            <legend>Customer details</legend>
            <div className="custom-grid">
              {" "}
              <label>
                Name (required)
                <input name="name" required maxLength={100} />
                {fieldError("name")}
              </label>
              <label>
                Mobile number{" "}
                {withWhatsApp && !whatsapp
                  ? "(required for WhatsApp)"
                  : "(optional)"}
                <input
                  name="phone"
                  type="tel"
                  value={mobile}
                  placeholder="+91"
                  onBlur={() => normalize(mobile, setMobile)}
                  onChange={(e) => setMobile(e.target.value)}
                  required={withWhatsApp && !whatsapp}
                />
                {fieldError("phone")}
              </label>
              <label>
                Email {withEmail ? "(required for delivery)" : "(optional)"}
                <input
                  name="email"
                  type="email"
                  required={withEmail}
                  maxLength={254}
                  autoComplete="email"
                />
                {fieldError("email")}
              </label>
              <label>
                Instagram (optional)
                <input name="instagram" maxLength={100} />
                {fieldError("instagram")}
              </label>
              <label>
                Customer notes (optional)
                <textarea name="notes" maxLength={1000} />
                {fieldError("notes")}
              </label>
              <label>
                Internal notes (optional)
                <textarea name="internal" maxLength={1000} />
                {fieldError("internal")}
              </label>
              {fieldError("contact")}
            </div>
          </fieldset>

          <fieldset className="desk-section">
            <legend>Package and schedule</legend>
            <div className="custom-grid">
              <label>
                Package (required)
                <select
                  name="plan"
                  required
                  value={packageId}
                  onChange={(e) => {
                    setPackageId(e.target.value);
                    setMinutes("");
                    setSlots([]);
                    setStart("");
                  }}
                >
                  {active.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {fieldError("plan")}
              </label>
              {!rental && (
                <label>
                  Custom duration (optional, minutes)
                  <input
                    name="minutes"
                    type="number"
                    min={1}
                    max={1440}
                    placeholder={String(plan?.minutes ?? "")}
                    value={minutes}
                    onChange={(e) => {
                      setMinutes(e.target.value);
                      setSlots([]);
                      setStart("");
                    }}
                  />
                  {fieldError("minutes")}
                </label>
              )}
              <label>
                {rental
                  ? "Pickup Date (IST, required)"
                  : "Booking date (IST, required)"}
                <input
                  type="date"
                  required
                  min={indianDate()}
                  value={day}
                  onChange={(e) => {
                    setDay(e.target.value);
                    setSlots([]);
                    setStart("");
                  }}
                />
              </label>
              <label>
                {rental ? "Pickup Time (IST)" : "Start (IST)"}
                {customTime === undefined ? (
                  <select
                    name="start"
                    required
                    value={start}
                    onChange={(e) => setStart(e.target.value)}
                  >
                    <option value="">Choose an available time</option>
                    {usableSlots.map((s) => (
                      <option key={s.starts_at} value={s.starts_at}>
                        {timeLabel(s.starts_at)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="time"
                    name="start"
                    value={customTime}
                    required
                    onChange={(event) => {
                      setCustomTime(event.target.value);
                      setSlots([]);
                      setStart("");
                      setLoading(false);
                    }}
                  />
                )}
                {fieldError("start")}
              </label>
            </div>
            {checking && <SlotSearch />}
            {current && hoursLabel(availability) && <p>{hoursLabel(availability)}</p>}
            <div className="actions">
              <p role="status">
                {loading
                  ? "Checking live availability…"
                  : (current && availabilityError) ||
                    (current && availability?.reason
                      ? availabilityMessage(availability.reason, availability)
                      : usableSlots.length
                        ? "Live availability checked"
                        : customTime === ""
                          ? "Enter a start time to check availability"
                          : "")}
              </p>
              {current && nextDate && (
                <>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      setDay(nextDate.day);
                      setCustomTime(undefined);
                      setOverride(false);
                      setSlots([]);
                      setStart("");
                      setRefreshCount((n) => n + 1);
                    }}
                  >
                    Select Next Available Date
                  </button>
                  <span>Next available {nextSlotLabel(nextDate)}</span>
                </>
              )}
              {!override && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setCustomTime(customTime === undefined ? "" : undefined);
                    setSlots([]);
                    setStart("");
                    setLoading(false);
                  }}
                >
                  {customTime === undefined
                    ? rental
                      ? "Enter a custom pickup time"
                      : "Enter a specific time"
                    : "Choose from available times"}
                </button>
              )}
              <button
                type="button"
                className="button secondary"
                onClick={() => setRefreshCount((n) => n + 1)}
              >
                Refresh Times
              </button>
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={override}
                onChange={(e) => {
                  setOverride(e.target.checked);
                  setCustomTime(e.target.checked ? "" : undefined);
                  setSlots([]);
                  setStart("");
                  setAvailability(undefined);
                  setLoading(false);
                }}
              />
              Administrator scheduling override
            </label>
            {override && (
              <label>
                Override reason (required)
                <textarea
                  name="overrideReason"
                  minLength={5}
                  maxLength={240}
                  required
                />
                {fieldError("overrideReason")}
              </label>
            )}
            {slot &&
              (rental && plan ? (
                <dl className="summary">
                  <RentalTimeFields
                    start={slot.starts_at}
                    end={slot.ends_at}
                    minutes={plan.minutes}
                  />
                </dl>
              ) : (
                <p>Session ends {ist(slot.ends_at)} IST</p>
              ))}
          </fieldset>
          <fieldset className="desk-section">
            <legend>Payment</legend>
            <div className="custom-grid">
              {" "}
              <label>
                Payment
                <select
                  name="method"
                  value={method}
                  onChange={(e) => {
                    setMethod(e.target.value);
                    setReceived(undefined);
                  }}
                >
                  <option value="later">Pay later</option>
                  <option value="cash">Cash received</option>
                  <option value="upi">UPI received</option>
                  <option value="other">Other payment received</option>
                  <option value="complimentary">Complimentary</option>
                  <option value="famgateway">Open FamGateway checkout</option>
                </select>
                {fieldError("method")}
              </label>
              <label>
                Discount (optional, ₹)
                <input
                  name="discount"
                  type="number"
                  min="0"
                  step=".01"
                  value={discount}
                  onChange={(e) => {
                    setDiscount(e.target.value);
                    setReceived(undefined);
                  }}
                />
                {fieldError("discount")}
              </label>
              <label>
                Additional charges (optional, ₹)
                <input
                  name="extra"
                  type="number"
                  min="0"
                  step=".01"
                  value={extra}
                  onChange={(e) => {
                    setExtra(e.target.value);
                    setReceived(undefined);
                  }}
                />
                {fieldError("extra")}
              </label>
              {fullPayment && (
                <label>
                  Amount received (₹, required)
                  <input
                    name="received"
                    type="number"
                    required
                    min="0"
                    step=".01"
                    value={received ?? (total / 100).toFixed(2)}
                    onChange={(e) => setReceived(e.target.value)}
                  />
                  {fieldError("received")}
                </label>
              )}
              {method === "upi" && (
                <label>
                  UPI reference (optional)
                  <input
                    name="utr"
                    inputMode="numeric"
                    pattern="[0-9]{12}"
                    maxLength={12}
                  />
                  {fieldError("utr")}
                </label>
              )}
              {(fullPayment || method === "complimentary") && (
                <label>
                  {method === "complimentary"
                    ? "Complimentary reason (required)"
                    : "Payment note (optional)"}
                  <textarea
                    name="paymentNote"
                    required={method === "complimentary"}
                    minLength={method === "complimentary" ? 5 : undefined}
                    maxLength={500}
                  />
                  {fieldError("paymentNote")}
                </label>
              )}
            </div>
          </fieldset>
          <fieldset className="desk-section">
            <legend>Delivery preference</legend>
            <div className="custom-grid">
              {" "}
              <label>
                Delivery
                <select
                  name="delivery"
                  value={delivery}
                  onChange={(e) => setDelivery(e.target.value)}
                >
                  <option value="in_person">In person</option>
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="both">Both</option>
                </select>
                {fieldError("delivery")}
              </label>
              {withWhatsApp && (
                <label>
                  WhatsApp number (if different)
                  <input
                    name="whatsapp"
                    type="tel"
                    value={whatsapp}
                    onBlur={() => normalize(whatsapp, setWhatsapp)}
                    onChange={(e) => setWhatsapp(e.target.value)}
                  />
                  {fieldError("whatsapp")}
                </label>
              )}
              {delivery !== "in_person" && (
                <label className="check">
                  <input type="checkbox" name="deliveryConsent" />
                  The customer agreed to receive their ticket via the selected
                  channel.
                </label>
              )}
            </div>
          </fieldset>
          <fieldset className="desk-section desk-summary">
            <legend>Booking summary</legend>{" "}
            <p>
              Booking total{" "}
              <strong>{money(method === "complimentary" ? 0 : total)}</strong>
            </p>
            <label className="check">
              <input name="eligible" type="checkbox" required />
              Eligibility and terms confirmed with customer
              {fieldError("eligible")}
            </label>
            {error && (
              <p role="alert" className="error">
                {!error.field && error.error}{" "}
                {error.operationId && "Operation ID " + error.operationId}
              </p>
            )}
            <button className="button" disabled={!slot || saving || total < 0}>
              {saving ? "Creating booking…" : "Create Booking"}
            </button>
          </fieldset>
        </form>
      )}
    </details>
  );
}
