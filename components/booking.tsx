"use client";
import { useState, useEffect } from "react";
import Link from "next/link";
import { CheckoutCard, type CheckoutDetails } from "./checkout-card";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Gamepad2,
  Monitor,
} from "lucide-react";
import {
  duration,
  money,
  planTotal,
  time,
  ist,
  settings,
  type Plan,
} from "../lib/content";
type Slot = { starts_at: string; ends_at: string; state: string };
type Receipt = {
  reference: string;
  name: string;
  plan_name: string;
  total: number;
  starts_at: string;
  ends_at: string;
  status: string;
  payment: string;
  payment_required: boolean;
  checkout_expires_at: string;
  upi_state: string | null;
  session_start: string | null;
  session_end: string | null;
};
export async function send(payload: Record<string, unknown>) {
  const res = await fetch("/api/arena", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );
const label = (d: string) =>
  new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(d));
function Summary({ b }: { b: Receipt }) {
  return (
    <dl className="summary">
      <dt>Reference</dt>
      <dd>{b.reference}</dd>
      <dt>Customer</dt>
      <dd>{b.name}</dd>
      <dt>Package</dt>
      <dd>{b.plan_name}</dd>
      <dt>Date and time</dt>
      <dd>
        {ist(b.starts_at)} – {time(b.ends_at)} IST
      </dd>
      <dt>Total</dt>
      <dd>{money(b.total)}</dd>
      <dt>Booking status</dt>
      <dd>{b.status === "pending" ? "Pending confirmation" : b.status}</dd>
      <dt>Payment</dt>
      <dd>{b.payment}</dd>
    </dl>
  );
}
export function Booking({
  plans,
  config,
  online,
  checkoutEnabled,
  initialPlan,
  initialDate,
}: {
  plans: Plan[];
  config: typeof settings;
  online: boolean;
  checkoutEnabled: boolean;
  initialPlan?: string;
  initialDate?: string;
}) {
  const pre = plans.find(
    (p) =>
      p.id === initialPlan && p.active && config[p.platform as "pc" | "ps5"],
  );
  const [step, setStep] = useState(pre ? 2 : 0),
    [platform, setPlatform] = useState(pre?.platform || ""),
    [plan, setPlan] = useState(pre?.id || ""),
    [date, setDate] = useState(initialDate || ""),
    [slot, setSlot] = useState<Slot>(),
    [slots, setSlots] = useState<Slot[]>([]),
    [days, setDays] = useState<Record<string, boolean>>({});
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [receipt, setReceipt] = useState<{
      booking: Receipt;
      key: string;
      checkout: CheckoutDetails | null;
    }>();
  const [customer, setCustomer] = useState({
    name: "",
    email: "",
    phone: "",
    instagram: "",
    notes: "",
    eligible: false,
    terms: false,
    website: "",
  });
  const selected = plans.find((p) => p.id === plan);
  const firstDay = today();
  const maxDay =
    config.maxAdvance === null
      ? config.end
      : new Date(Date.parse(firstDay) + config.maxAdvance * 86400000)
          .toISOString()
          .slice(0, 10);
  const dates: string[] = [];
  for (
    let d = new Date(
      (config.start > today() ? config.start : today()) + "T00:00:00Z",
    );
    d.toISOString().slice(0, 10) <= config.end &&
    d.toISOString().slice(0, 10) <= maxDay &&
    dates.length < 90;
    d.setUTCDate(d.getUTCDate() + 1)
  )
    dates.push(d.toISOString().slice(0, 10));
  const calendarFirst = dates[0];
  const calendarLast = dates.at(-1);
  const [dateRefresh, setDateRefresh] = useState(0);
  useEffect(() => {
    if (!online || !plan || step !== 2 || !calendarFirst || !calendarLast)
      return;
    const ctrl = new AbortController();
    setDays({});
    const params = new URLSearchParams({
      action: "days",
      first: calendarFirst,
      last: calendarLast,
      plan,
    });
    fetch("/api/arena?" + params, { signal: ctrl.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        setDays(
          Object.fromEntries(
            data.map((v: { day: string; available: boolean }) => [
              v.day,
              v.available,
            ]),
          ),
        );
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [online, plan, step, calendarFirst, calendarLast, dateRefresh]);
  useEffect(() => {
    if (!online || !plan || !date || step !== 3) return;
    const ctrl = new AbortController();
    setLoading(true);
    setSlots([]);
    fetch(
      "/api/arena?action=slots&date=" +
        encodeURIComponent(date) +
        "&plan=" +
        encodeURIComponent(plan),
      { signal: ctrl.signal },
    )
      .then(async (r) => {
        const v = await r.json();
        if (!r.ok) throw Error(v.error);
        setSlots(v);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [date, plan, online, step]);
  function go(i: number) {
    setError("");
    setStep(i);
  }
  async function submit() {
    if (!slot || !selected || loading) return;
    setLoading(true);
    setError("");
    try {
      setReceipt(
        await send({
          action: "book",
          expected: planTotal(selected),
          plan,
          start: slot.starts_at,
          ...customer,
        }),
      );
    } catch (e) {
      setSlot(undefined);
      setStep(3);
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  if (receipt)
    return (
      <div className="panel booking-panel">
        <CheckCircle2 className="accent" size={36} />
        <h2>
          {receipt.checkout
            ? "Complete your booking"
            : "Booking request submitted"}
        </h2>
        <p>
          {receipt.booking.upi_state === "submitted"
            ? "Payment reference received. Escape will verify the transfer before confirming."
            : "Save this private tracking link to check your booking later."}
        </p>
        <Summary b={receipt.booking} />
        {receipt.checkout && (
          <CheckoutCard
            details={receipt.checkout}
            total={receipt.booking.total}
            expires={receipt.booking.checkout_expires_at}
            submit={async (reference) => {
              await send({ action: "payment", key: receipt.key, reference });
              setReceipt({
                ...receipt,
                checkout: null,
                booking: {
                  ...receipt.booking,
                  upi_state: "submitted",
                  status: "under review",
                },
              });
            }}
          />
        )}
        <div className="actions">
          <Link className="button" href={"/track#" + receipt.key}>
            Track Booking
          </Link>
          <button className="button secondary" onClick={() => window.print()}>
            Print or save PDF
          </button>
          <a className="button secondary" href={config.instagram}>
            Contact on Instagram
          </a>
        </div>
        <input
          readOnly
          aria-label="Private tracking link"
          value={
            typeof window !== "undefined"
              ? window.location.origin + "/track#" + receipt.key
              : "/track#" + receipt.key
          }
          onFocus={(e) => e.target.select()}
        />
      </div>
    );
  if (config.paused || !dates.length || !online)
    return (
      <div className="panel booking-panel">
        <h2>
          {!dates.length
            ? firstDay > config.end
              ? "Festival bookings have ended"
              : "Booking dates are not open yet"
            : config.paused
              ? "Bookings are paused"
              : "Online booking is temporarily unavailable"}
        </h2>
        <p>Contact Escape Gaming Arena on Instagram for updates.</p>
        <a className="button" href={config.instagram}>
          Contact on Instagram
        </a>
      </div>
    );
  const steps = ["Platform", "Package", "Date", "Time", "Details", "Review"];
  return (
    <div className="panel booking-panel">
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined}>
            <button disabled={i >= step} onClick={() => go(i)}>
              {s}
            </button>
          </li>
        ))}
      </ol>
      {selected && step >= 2 && step < 5 && (
        <div className="booking-cart">
          <div>
            <span>YOUR BOOKING</span>
            <strong>
              {selected.name} · {duration(selected.minutes)}
            </strong>
            {slot && (
              <small>
                {ist(slot.starts_at)} – {time(slot.ends_at)} IST
              </small>
            )}
          </div>
          <strong>{money(planTotal(selected))}</strong>
          <button type="button" className="text-link" onClick={() => go(1)}>
            Change plan
          </button>
        </div>
      )}
      {step === 0 && (
        <>
          <h2>Select your platform</h2>
          <div className="selection">
            {[
              ["ps5", "PS5 · GTA VI"],
              ["pc", "PC · Minecraft"],
            ].map(([id, title]) => (
              <button
                className="panel"
                key={id}
                disabled={
                  !config[id as "pc" | "ps5"] ||
                  !plans.some((p) => p.platform === id && p.active)
                }
                onClick={() => {
                  setPlatform(id);
                  setPlan("");
                  setSlot(undefined);
                  go(1);
                }}
              >
                {id === "ps5" ? <Gamepad2 /> : <Monitor />}
                {title}
              </button>
            ))}
          </div>
        </>
      )}
      {step === 1 && (
        <>
          <h2>Choose a package</h2>
          <div className="selection">
            {plans
              .filter((p) => p.platform === platform && p.active)
              .map((p) => (
                <button
                  className="panel"
                  key={p.id}
                  aria-pressed={p.id === plan}
                  onClick={() => {
                    setPlan(p.id);
                    setSlot(undefined);
                    go(2);
                  }}
                >
                  {p.name}
                  <small>{duration(p.minutes)}</small>
                  <strong>{money(planTotal(p))}</strong>
                </button>
              ))}
          </div>
        </>
      )}
      {step === 2 && (
        <>
          <h2>Choose a date</h2>
          {!Object.keys(days).length && !error && (
            <p role="status">Checking available dates…</p>
          )}
          {error && (
            <button
              className="button secondary"
              onClick={() => {
                setError("");
                setDateRefresh(dateRefresh + 1);
              }}
            >
              Retry Calendar
            </button>
          )}
          <div className="selection calendar">
            {dates.map((d) => (
              <button
                key={d}
                className="panel"
                disabled={config.closed.includes(d) || days[d] !== true}
                aria-pressed={date === d}
                onClick={() => {
                  setDate(d);
                  setSlot(undefined);
                  go(3);
                }}
              >
                <CalendarDays size={20} />
                {label(d)}
                <small>
                  {config.closed.includes(d)
                    ? "Closed"
                    : days[d] === false
                      ? "Unavailable"
                      : d.endsWith("12-24")
                        ? "Christmas Eve"
                        : d.endsWith("12-25")
                          ? "Christmas Day"
                          : days[d]
                            ? "Available"
                            : ""}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      {step === 3 && (
        <>
          <h2>Choose a start time</h2>
          <p>
            {label(date)} · {duration(selected?.minutes || 0)} · IST
          </p>
          {loading ? (
            <div className="skeleton" aria-label="Loading time slots" />
          ) : !slots.some((s) => s.state === "available") ? (
            <p>
              All gaming slots are currently booked or unavailable for this
              date. Please select another date.
            </p>
          ) : null}
          <div className="slot-grid">
            {slots.map((s) => (
              <button
                key={s.starts_at}
                className="panel"
                aria-pressed={s.starts_at === slot?.starts_at}
                disabled={s.state !== "available"}
                onClick={() => {
                  setSlot(s);
                  go(4);
                }}
              >
                {time(s.starts_at)}
                <small>
                  {s.state === "available"
                    ? "Ends " + time(s.ends_at)
                    : s.state}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      {step === 4 && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            go(5);
          }}
        >
          <h2>Your details</h2>
          <label>
            Name
            <input
              required
              minLength={2}
              maxLength={100}
              value={customer.name}
              onChange={(e) =>
                setCustomer({ ...customer, name: e.target.value })
              }
            />
          </label>
          <label>
            Email
            <input
              required
              type="email"
              value={customer.email}
              onChange={(e) =>
                setCustomer({ ...customer, email: e.target.value })
              }
            />
          </label>
          <label>
            Mobile number
            <input
              required
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              maxLength={25}
              pattern="(?:\+91[ ]?|91[ ]?)?[6-9][0-9]{9}"
              placeholder="10-digit Indian mobile number"
              value={customer.phone}
              onChange={(e) =>
                setCustomer({ ...customer, phone: e.target.value })
              }
            />
          </label>
          <label>
            Instagram username (optional)
            <input
              maxLength={50}
              value={customer.instagram}
              onChange={(e) =>
                setCustomer({ ...customer, instagram: e.target.value })
              }
            />
          </label>
          <label>
            Special requests (optional)
            <textarea
              maxLength={2000}
              value={customer.notes}
              onChange={(e) =>
                setCustomer({ ...customer, notes: e.target.value })
              }
            />
          </label>
          <input
            className="trap"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            value={customer.website}
            onChange={(e) =>
              setCustomer({ ...customer, website: e.target.value })
            }
          />
          <label className="check">
            <input
              required
              type="checkbox"
              checked={customer.eligible}
              onChange={(e) =>
                setCustomer({ ...customer, eligible: e.target.checked })
              }
            />
            {platform === "ps5"
              ? "I meet the applicable age rating for GTA VI."
              : "I meet the game’s age requirements and have guardian involvement where required."}
          </label>
          <label className="check">
            <input
              required
              type="checkbox"
              checked={customer.terms}
              onChange={(e) =>
                setCustomer({ ...customer, terms: e.target.checked })
              }
            />{" "}
            I accept the{" "}
            <Link href="/policies" target="_blank">
              booking policies
            </Link>
            .
          </label>
          <button className="button">
            Review Booking <ArrowRight size={17} />
          </button>
        </form>
      )}
      {step === 5 && selected && slot && (
        <>
          <h2>Review your booking</h2>
          <dl className="summary">
            <dt>Platform</dt>
            <dd>{platform === "ps5" ? "PlayStation 5" : "PC"}</dd>
            <dt>Plan</dt>
            <dd>
              {selected.name} · {duration(selected.minutes)}
            </dd>
            <dt>When</dt>
            <dd>
              {ist(slot.starts_at)} – {time(slot.ends_at)} IST
            </dd>
            <dt>Base price</dt>
            <dd>{money(selected.price)}</dd>
            <dt>Discount</dt>
            <dd>{money(selected.discount ?? 0)}</dd>
            <dt>Additional charges</dt>
            <dd>₹0</dd>
            <dt>Total</dt>
            <dd>{money(planTotal(selected))}</dd>
          </dl>
          <p>
            {checkoutEnabled && planTotal(selected) > 0
              ? "Continue to checkout to hold this slot and review the payment instructions."
              : "Your request will be unpaid and pending confirmation."}
          </p>
          <button className="button" disabled={loading} onClick={submit}>
            {loading
              ? "Reserving…"
              : checkoutEnabled && planTotal(selected) > 0
                ? "Continue to Checkout"
                : "Submit Booking Request"}
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {step > 0 && (
        <button
          className="button secondary back"
          disabled={loading}
          onClick={() => go(step - 1)}
        >
          Back
        </button>
      )}
    </div>
  );
}
export function Tracking() {
  const [key, setKey] = useState(""),
    [result, setResult] = useState<{
      booking: Receipt;
      checkout: CheckoutDetails | null;
      history: { status: string; created_at: string }[];
      requests: { kind: string; status: string; created_at: string }[];
    }>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  async function lookup(k: string) {
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      setResult(
        await send({ action: "track", key: k.trim().split("#").at(-1) }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const value = window.location.hash.slice(1);
    if (value) {
      setKey(value);
      void lookup(value);
    }
  }, []);
  return (
    <div className="panel booking-panel">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void lookup(key);
        }}
      >
        <label>
          Private tracking key or link
          <input
            value={key}
            onChange={(e) => setKey(e.target.value)}
            required
            autoComplete="off"
          />
        </label>
        <button className="button" disabled={busy}>
          {busy ? "Checking…" : "Track Booking"}
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <Summary b={result.booking} />
          {result.checkout && (
            <CheckoutCard
              details={result.checkout}
              total={result.booking.total}
              expires={result.booking.checkout_expires_at}
              submit={async (reference) => {
                await send({
                  action: "payment",
                  key: key.trim().split("#").at(-1),
                  reference,
                });
                setNotice("Payment reference submitted for verification.");
                await lookup(key);
              }}
            />
          )}
          {result.booking.upi_state === "submitted" && (
            <p>
              Payment reference submitted. Your booking is awaiting
              verification.
            </p>
          )}
          {result.booking.upi_state === "rejected" && (
            <p>
              Escape couldn’t verify the reference. Check your UPI history
              before resubmitting or contact the arena if you already paid.
            </p>
          )}
          {result.booking.status === "completed" && (
            <form
              className="panel"
              onSubmit={async (e) => {
                e.preventDefault();
                setError("");
                setNotice("");
                setBusy(true);
                try {
                  await send({
                    action: "giveaway",
                    key: key.trim().split("#").at(-1),
                    eligible: true,
                  });
                  setNotice("You’re entered in the giveaway.");
                } catch (error) {
                  setError((error as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <h3>Lucky Winner Giveaway</h3>
              <p>Entry requires at least 30 minutes of completed play.</p>
              <label className="check">
                <input required type="checkbox" /> I accept the{" "}
                <Link href="/giveaway">giveaway rules</Link>.
              </label>
              <button className="button secondary" disabled={busy}>
                Enter Giveaway
              </button>
            </form>
          )}

          <h3>Status history</h3>
          <ol>
            {result.history.map((h, i) => (
              <li key={i}>
                {h.status === "pending"
                  ? "Booking request submitted"
                  : h.status}{" "}
                · {ist(h.created_at)}
              </li>
            ))}
          </ol>
          {result.requests.map((r, i) => (
            <p key={i}>
              {r.kind} requested · {r.status} · {ist(r.created_at)}
            </p>
          ))}
          {[
            "pending",
            "under review",
            "confirmed",
            "ready",
            "rescheduled",
          ].includes(result.booking.status) && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                setBusy(true);
                setError("");
                setNotice("");
                try {
                  await send({
                    action: "change",
                    key: key.trim().split("#").at(-1),
                    kind: f.get("kind"),
                    message: f.get("message"),
                  });
                  setNotice("Your request was sent for review.");
                  await lookup(key);
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                Change request
                <select name="kind">
                  <option value="cancellation">Cancellation</option>
                  <option value="rescheduling">Rescheduling</option>
                </select>
              </label>
              <label>
                Details
                <textarea
                  name="message"
                  required
                  minLength={5}
                  maxLength={2000}
                />
              </label>
              <button className="button secondary" disabled={busy}>
                Send Request
              </button>
            </form>
          )}
          {notice && <p role="status">{notice}</p>}
        </>
      )}
    </div>
  );
}
export function Enquiry() {
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="panel"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const fields = new FormData(form);
        setBusy(true);
        setError("");
        setNotice("");
        try {
          await send({
            action: "contact",
            name: fields.get("name"),
            email: fields.get("email"),
            message: fields.get("message"),
            website: fields.get("website"),
          });
          form.reset();
          setNotice("Your message has been sent.");
        } catch (error) {
          setError((error as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Name
        <input name="name" required minLength={2} maxLength={100} />
      </label>
      <label>
        Email
        <input name="email" type="email" required maxLength={254} />
      </label>
      <label>
        Message
        <textarea name="message" required minLength={5} maxLength={2000} />
      </label>
      <input
        className="trap"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
      />
      <button className="button" disabled={busy}>
        {busy ? "Sending…" : "Send Message"}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
    </form>
  );
}
