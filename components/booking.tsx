"use client";
import { useState, useEffect, useRef } from "react";
import Link from "next/link";
import { SlotSearch } from "./slot-search";
import { BookingConfirmation, BookingSchedule } from "./booking-confirmation";
import { passArtwork, paymentStatus } from "../lib/payment-display";
import { FileDown, QrCode, ScanBarcode, Ticket, TriangleAlert } from "lucide-react";
import {
  availabilityMessage,
  calendarStatus,
  hoursLabel,
  nextSlotLabel,
  rentalStatus,
  type Availability,
  type Slot,
} from "../lib/availability";
import { RentalTimeFields } from "./rental-times";
import { playArenaSound } from "../lib/arena-sound";
import { StatusPill } from "./status-pill";
import { CheckoutCard, type CheckoutDetails } from "./checkout-card";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Copy,
  Download,
  Mail,
  MessageCircle,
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
type Receipt = {
  reference: string;
  name: string;
  plan_name: string;
  plan_id?: string | null;
  platform?: string;
  base_price?: number;
  discount?: number;
  additional_charges?: number;
  offline_method?: string | null;
  payment_provider?: string;
  paid_amount?: number;
  checkout_replaced?: boolean;
  booking_mode?: "session" | "rental";
  minutes: number;
  rental_collected_at?: string | null;
  rental_returned_at?: string | null;
  total: number;
  starts_at: string;
  ends_at: string;
  status: string;
  payment: string;
  payment_required: boolean;
  checkout_expires_at: string;
  upi_state: string | null;
  delivery_preference?: "email" | "whatsapp" | "both" | null;
  session_start: string | null;
  session_end: string | null;
  session_paused_at?: string | null;
};
type DeliveryCapabilities = { email: boolean; whatsapp: boolean };

async function saveInvoice(key: string, file: string, action = "invoice") {
  const response = await fetch("/api/arena", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, key }),
  });
  if (!response.ok)
    throw Error("Could not download your invoice. Try again in a moment.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = file + ".pdf";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function TicketDelivery({
  booking,
  trackingKey,
  capabilities,
}: {
  booking: Receipt;
  trackingKey: string;
  capabilities?: DeliveryCapabilities;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  const choice = booking.delivery_preference;
  const link =
    typeof window === "undefined"
      ? ""
      : location.origin + "/track#" + trackingKey;
  const email = choice === "email" || choice === "both";
  const whatsapp = choice === "whatsapp" || choice === "both";
  return (
    <div className="ticket-delivery">
      <h3>Private ticket link</h3>
      {!email && !whatsapp && (
        <p>
          Use this link at the front desk or download a copy of your ticket.
        </p>
      )}
      {email && (
        <p>
          <Mail size={16} />{" "}
          {capabilities?.email
            ? "Email delivery requested for your booking address."
            : "Use the ticket link or download the invoice here."}
        </p>
      )}
      {whatsapp && (
        <p>
          <MessageCircle size={16} />{" "}
          {capabilities?.whatsapp
            ? "WhatsApp delivery requested for your booking number."
            : "Send the private link to yourself using WhatsApp."}
        </p>
      )}
      <div className="actions">
        <button
          type="button"
          className="button secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopyStatus("Private link copied.");
            } catch {
              setCopyStatus("Select and copy the private link below.");
            }
          }}
        >
          <Copy size={16} /> Copy private link
        </button>
        {link && (
          <a
            className="button secondary"
            href={"https://wa.me/?text=" + encodeURIComponent(link)}
            rel="noopener noreferrer"
            target="_blank"
          >
            Share on WhatsApp
          </a>
        )}
      </div>
      <input
        readOnly
        value={link}
        aria-label="Private ticket link"
        onFocus={(e) => e.target.select()}
      />
      {copyStatus && <p role="status">{copyStatus}</p>}
    </div>
  );
}

class ArenaRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
export async function send(
  payload: Record<string, unknown>,
  signal?: AbortSignal,
) {
  const res = await fetch("/api/arena", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  const data = await res.json();
  if (!res.ok) throw new ArenaRequestError(data.error, res.status);
  return data;
}
type BookingSnapshot = {
  booking: Receipt;
  state: string;
  acceptingPayment: boolean;
  gatewayState: string | null;
};
type TrackingResult = {
  booking: Receipt;
  checkout: CheckoutDetails | null;
  ticket?: {
    invoice: string;
    expires: string;
    state: string;
    qr: string | null;
    barcode: string | null;
  } | null;
  gatewayState?: string | null;
  delivery?: DeliveryCapabilities;
  history: { status: string; created_at: string }[];
  requests: { kind: string; status: string; created_at: string }[];
};

function useBookingSync(
  key: string,
  receive: (
    snapshot: BookingSnapshot,
    signal: AbortSignal,
  ) => void | Promise<void>,
  refresh = 0,
) {
  const handler = useRef(receive);
  useEffect(() => {
    handler.current = receive;
  }, [receive]);
  useEffect(() => {
    if (!key) return;
    const control = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let checking = false;
    async function check() {
      if (control.signal.aborted || document.hidden || checking) return;
      checking = true;
      try {
        const snapshot = await send(
          { action: "booking status", key },
          control.signal,
        );
        if (!control.signal.aborted)
          await handler.current(snapshot, control.signal);
      } catch {
        // Resume local synchronization on the next interval or when the tab returns.
      } finally {
        checking = false;
        if (!control.signal.aborted) timer = setTimeout(check, 2500);
      }
    }
    const visible = () => {
      clearTimeout(timer);
      void check();
    };
    void check();
    document.addEventListener("visibilitychange", visible);
    return () => {
      control.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [key, refresh]);
}

function BookingStop({ booking, state }: { booking: Receipt; state?: string }) {
  const place = booking.status;
  const status =
    booking.payment === "refunded"
      ? "refunded"
      : ["cancelled", "rejected", "no-show", "expired"].includes(place)
        ? place
        : state;
  if (
    !["cancelled", "rejected", "no-show", "expired", "refunded"].includes(
      status ?? "",
    )
  )
    return null;
  const cancelled = status === "cancelled";
  const title = cancelled
    ? "Booking Cancelled"
    : status === "refunded"
      ? "Payment Refunded"
      : status === "rejected"
        ? "Booking Rejected"
        : status === "expired"
          ? "Booking Expired"
          : "Booking Closed";
  return (
    <section className="payment-stop panel stack" role="status">
      <TriangleAlert className="warning-emblem" size={32} aria-hidden="true" />
      <h2>{title}</h2>
      <p>
        {cancelled && !booking.checkout_replaced
          ? "This booking has been cancelled by Escape Gaming Arena. Please do not make a payment for this booking."
          : booking.checkout_replaced
            ? "This checkout was closed when you changed the promo. Please do not pay using the previous QR."
            : "This booking no longer accepts payment. Contact Escape if you already sent a transfer."}
      </p>
      <div className="actions">
        <a className="button" href="/book">
          Book Another Slot
        </a>
        <Link className="button secondary" href="/contact">
          Contact Escape
        </Link>
      </div>
    </section>
  );
}

function PaymentReview({ status }: { status?: string | null }) {
  return status === "review" ? (
    <p role="status">
      A payment for this booking needs staff review. Contact Escape with your
      booking reference before sending another payment.
    </p>
  ) : null;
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
      {b.booking_mode === "rental" ? (
        <RentalTimeFields
          start={b.starts_at}
          end={b.ends_at}
          minutes={b.minutes}
        />
      ) : (
        <>
          <dt>Date and time</dt>
          <dd>
            {ist(b.starts_at)} – {time(b.ends_at)} IST
          </dd>
        </>
      )}
      {b.rental_collected_at && (
        <>
          <dt>Actual pickup (IST)</dt>
          <dd>{ist(b.rental_collected_at)}</dd>
        </>
      )}
      {b.rental_returned_at && (
        <>
          <dt>Actual return (IST)</dt>
          <dd>{ist(b.rental_returned_at)}</dd>
        </>
      )}
      <dt>Total</dt>
      <dd>{money(b.total)}</dd>
      <dt>Booking status</dt>
      <dd>
        <StatusPill
          value={
            b.booking_mode === "rental"
              ? rentalStatus(b)
              : b.status === "pending"
                ? "pending confirmation"
                : b.status
          }
        />
      </dd>
      {(b.payment !== "unpaid" ||
        !["cancelled", "rejected", "no-show", "expired"].includes(
          b.status,
        )) && (
        <>
          <dt>Payment</dt>
          <dd>
            <StatusPill value={paymentStatus(b)} />
          </dd>
        </>
      )}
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
    [days, setDays] = useState<Record<string, Availability>>({});
  const [calendarReady, setCalendarReady] = useState(false);
  const [calendarNext, setCalendarNext] = useState<Availability | null>(null);
  const [slotResult, setSlotResult] = useState<{ key: string; availability?: Availability; error?: string }>();
  const [slotRetry, retrySlots] = useState(0);
  const slotKey = JSON.stringify([plan, date, slotRetry]);
  const availability = slotResult?.key === slotKey ? slotResult.availability : undefined;
  const slotError = slotResult?.key === slotKey ? slotResult.error : undefined;
  const checkingSlots = step === 3 && slotResult?.key !== slotKey;
  const slots = availability?.slots ?? [];
  const customRequest = useRef<AbortController | null>(null);
  useEffect(() => () => customRequest.current?.abort(), [plan, date, step]);
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(false),
    [receipt, setReceipt] = useState<{
      booking: Receipt;
      key: string;
      checkout: CheckoutDetails | null;
      delivery?: DeliveryCapabilities;
      state?: string;
      gatewayState?: string | null;
    }>();
  const [syncVersion, setSyncVersion] = useState(0);
  const [replaceBusy, setReplaceBusy] = useState(false);
  const [replacing, setReplacing] = useState(false);
  useBookingSync(
    receipt?.key ?? "",
    (snapshot) => {
      setReceipt(
        (current) =>
          current && {
            ...current,
            booking: snapshot.booking,
            checkout: snapshot.acceptingPayment ? current.checkout : null,
            state: snapshot.state,
            gatewayState: snapshot.gatewayState,
          },
      );
    },
    syncVersion,
  );
  async function replaceCheckout() {
    if (
      !receipt ||
      replaceBusy ||
      !window.confirm(
        "Close this checkout and review a new booking with a different promo? If you already paid, contact Escape instead.",
      )
    )
      return;
    setReplaceBusy(true);
    setError("");
    try {
      await send({
        action: "replace checkout",
        key: receipt.key,
        confirmed: true,
      });
      setReceipt(undefined);
      setReplacing(true);
      go(5);
    } catch (error) {
      setError((error as Error).message);
      setSyncVersion((n) => n + 1);
    } finally {
      setReplaceBusy(false);
    }
  }
  const successHeading = useRef<HTMLHeadingElement>(null);
  const confirmed = receipt?.booking.payment === "received";
  useEffect(() => {
    if (confirmed) {
      (
        document.getElementById("booking-confirmed") ?? successHeading.current
      )?.focus();
      if (receipt?.booking.total) playArenaSound("success");
    }
  }, [confirmed]);
  const [customer, setCustomer] = useState({
    name: "",
    email: "",
    phone: "",
    delivery: "email",
    instagram: "",
    notes: "",
    eligible: false,
    terms: false,
    website: "",
  });
  const selected = plans.find((p) => p.id === plan);
  const rental = selected?.booking_mode === "rental";
  const [code, setCode] = useState("");
  const [coupon, setCoupon] = useState<{
    code: string;
    discount: number;
    total: number;
    plan: string;
  } | null>(null);
  const currentCoupon = coupon?.plan === plan ? coupon : null;
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState("");
  const applying = useRef(false);
  const promoPlan = useRef(plan);
  promoPlan.current = plan;
  async function applyCoupon() {
    if (applying.current || currentCoupon || !code.trim()) return;
    applying.current = true;
    setPromoBusy(true);
    setPromoError("");
    const query = new URLSearchParams({ action: "coupon", plan, code });
    try {
      const response = await fetch("/api/arena?" + query, {
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      if (promoPlan.current === plan) setCoupon({ ...result, plan });
    } catch (e) {
      if (promoPlan.current === plan) setPromoError((e as Error).message);
    } finally {
      applying.current = false;
      setPromoBusy(false);
    }
  }
  const [customTime, setCustomTime] = useState("");
  const customStart =
    customTime && date ? new Date(date + "T" + customTime + ":00+05:30") : null;
  const customEnd =
    selected && customStart && Number.isFinite(customStart.getTime())
      ? new Date(customStart.getTime() + selected.minutes * 60000)
      : null;
  async function useCustomTime() {
    if (!customStart || !customEnd) return;
    customRequest.current?.abort();
    const controller = new AbortController();
    customRequest.current = controller;
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({
        action: "time",
        plan,
        start: customStart.toISOString(),
      });
      const r = await fetch("/api/arena?" + query, { cache: "no-store", signal: controller.signal });
      const next = await r.json();
      if (controller.signal.aborted) return;
      if (!r.ok || next?.state !== "available")
        throw Error(
          next?.error || "This start time is unavailable. Try another time.",
        );
      setSlot(next);
      go(4);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (customRequest.current === controller) setLoading(false);
    }
  }
  const rentalSchedule = rental ? config.rental : null;
  const periodStart = rentalSchedule?.start ?? config.start;
  const periodEnd = rentalSchedule?.end ?? config.end;
  const firstDay = today();
  const maxDay =
    config.maxAdvance === null
      ? periodEnd
      : new Date(Date.parse(firstDay) + config.maxAdvance * 86400000)
          .toISOString()
          .slice(0, 10);
  const dates: string[] = [];
  for (
    let d = new Date(
      (periodStart > firstDay ? periodStart : firstDay) + "T00:00:00Z",
    );
    d.toISOString().slice(0, 10) <= periodEnd &&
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
    setCalendarNext(null);
    setCalendarReady(false);
    const params = new URLSearchParams({
      action: "days",
      first: calendarFirst,
      last: calendarLast,
      plan,
    });
    if (initialDate) params.set("preferred", initialDate);
    fetch("/api/arena?" + params, { signal: ctrl.signal })
      .then(async (response) => {
        const data = await response.json();
        if (ctrl.signal.aborted) return;
        if (!response.ok) throw Error(data.error);
        setDays(
          Object.fromEntries(data.days.map((v: Availability) => [v.day, v])),
        );
        setCalendarNext(data.next);
        setDate((existing) => existing || data.next?.day || "");
        setCalendarReady(true);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [
    online,
    plan,
    step,
    calendarFirst,
    calendarLast,
    dateRefresh,
    initialDate,
  ]);
  useEffect(() => {
    if (!online || !plan || !date || step !== 3 || slotResult?.key === slotKey) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ action: "slots", date, plan });
    fetch("/api/arena?" + query, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const result = await response.json();
        if (!response.ok) throw Error(result.error);
        if (!controller.signal.aborted) setSlotResult({ key: slotKey, availability: result });
      })
      .catch((cause) => {
        if (!controller.signal.aborted) setSlotResult({ key: slotKey, error: cause.message || "Could not check available times." });
      });
    return () => controller.abort();
  }, [date, plan, online, step, slotKey, slotResult?.key]);
  function selectDate(day: string) {
    setDate(day);
    retrySlots((n) => n + 1);
    setCustomTime("");
    setSlot(undefined);
    go(3);
  }
  function go(i: number) {
    setError("");
    setStep(i);
  }
  async function submit() {
    if (!slot || !selected || loading || applying.current) return;
    playArenaSound("tap");
    setLoading(true);
    setError("");
    try {
      setReceipt(
        await send({
          action: "book",
          expected: currentCoupon?.total ?? planTotal(selected),
          coupon: currentCoupon?.code,
          plan,
          start: slot.starts_at,
          ...customer,
        }),
      );
    } catch (e) {
      if (e instanceof ArenaRequestError && e.status === 409) {
        setSlot(undefined);
        setStep(3);
      }
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }
  if (
    receipt &&
    receipt.booking.payment === "received" &&
    !["cancelled", "expired", "rejected", "no-show"].includes(
      receipt.booking.status,
    )
  )
    return (
      <div className="booking-confirmed-page">
        <BookingConfirmation
          key={receipt.booking.reference}
          booking={receipt.booking}
          trackingKey={receipt.key}
          invoice={() =>
            void saveInvoice(receipt.key, receipt.booking.reference).catch(
              (e) => setError(e.message),
            )
          }
        >
          <TicketDelivery
            booking={receipt.booking}
            trackingKey={receipt.key}
            capabilities={receipt.delivery}
          />
        </BookingConfirmation>
        <PaymentReview status={receipt.gatewayState} />
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    );
  if (receipt)
    return (
      <div
        className={
          "panel booking-panel" +
          (receipt.booking.payment === "received" ? " booking-success" : "")
        }
      >
        <progress
          className="booking-progress"
          aria-label="Checkout progress"
          max={8}
          value={receipt.booking.payment === "received" ? 8 : 7}
        />
        {receipt.booking.payment === "received" && (
          <CheckCircle2 className="accent" size={44} />
        )}
        {!["cancelled", "rejected", "expired", "no-show", "refunded"].includes(
          receipt.state ?? "",
        ) && (
          <h2 ref={successHeading} tabIndex={-1} aria-live="polite">
            {receipt.checkout
              ? "Complete your booking"
              : receipt.booking.payment === "received" ||
                  [
                    "confirmed",
                    "ready",
                    "rescheduled",
                    "started",
                    "completed",
                  ].includes(receipt.booking.status)
                ? "Booking confirmed"
                : "Booking request submitted"}
          </h2>
        )}
        <p>
          {receipt.booking.upi_state === "submitted"
            ? "Payment reference received. Escape will verify the transfer before confirming."
            : "Save this private tracking link to check your booking later."}
        </p>
        <BookingStop booking={receipt.booking} state={receipt.state} />
        <PaymentReview status={receipt.gatewayState} />
        <Summary b={receipt.booking} />
        {receipt.checkout && (
          <CheckoutCard
            details={receipt.checkout}
            total={receipt.booking.total}
            expires={receipt.booking.checkout_expires_at}
            check={(checkProvider) =>
              send({
                action: "gateway status",
                key: receipt.key,
                checkProvider,
              })
            }
            bookingSync
            complete={() => setSyncVersion((n) => n + 1)}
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
          {receipt.checkout && (
            <button
              className="button secondary"
              disabled={replaceBusy}
              onClick={() => void replaceCheckout()}
            >
              Change Promo Code
            </button>
          )}
          <Link className="button" href={"/track#" + receipt.key}>
            {receipt.booking.payment === "received"
              ? "Open gaming ticket"
              : "Track Booking"}
          </Link>
          {receipt.booking.payment === "received" && (
            <button
              className="button secondary"
              onClick={() =>
                void saveInvoice(receipt.key, receipt.booking.reference).catch(
                  (error) => setError(error.message),
                )
              }
            >
              <Download size={16} /> Download invoice
            </button>
          )}
        </div>
        {receipt.booking.payment === "received" && (
          <TicketDelivery
            booking={receipt.booking}
            trackingKey={receipt.key}
            capabilities={receipt.delivery}
          />
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
    );
  if (config.paused || !online)
    return (
      <div className="panel booking-panel">
        <h2>
          {config.paused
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
    <div className="panel booking-panel guided-booking">
      <progress
        className="booking-progress"
        aria-label="Booking progress"
        max={steps.length}
        value={step + 1}
      />
      <ol className="steps">
        {steps.map((s, i) => (
          <li key={s} aria-current={i === step ? "step" : undefined}>
            <button disabled={i >= step} onClick={() => go(i)}>
              {i < step && <CheckCircle2 size={14} aria-hidden="true" />} {s}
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
                {rental && "Pickup "}
                {ist(slot.starts_at)} {rental ? " · Return " : " – "}
                {ist(slot.ends_at)} IST
              </small>
            )}
          </div>
          <strong>{money(currentCoupon?.total ?? planTotal(selected))}</strong>
          <button type="button" className="text-link" onClick={() => go(1)}>
            Change plan
          </button>
        </div>
      )}
      <div className="booking-stage" key={step}>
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
            <div className="selection booking-package-grid">
              {plans
                .filter((p) => p.platform === platform && p.active)
                .map((p) => (
                  <button
                    className="panel"
                    key={p.id}
                    aria-pressed={p.id === plan}
                    onClick={() => {
                      setPlan(p.id);
                      setCoupon(null);
                      setCode("");
                      setPromoError("");
                      setDate(initialDate || "");
                      setSlot(undefined);
                      go(2);
                    }}
                  >
                    <img src={passArtwork(p.id, p.platform)} alt="" width={414} height={231} loading="lazy" />
                    <span>{p.name}</span>
                    <small>{p.booking_mode === "rental" ? "Take-home rental" : p.platform.toUpperCase() + " · On-site"} · {duration(p.minutes)}</small>
                    <strong>{money(planTotal(p))}</strong>
                  </button>
                ))}
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <h2>{rental ? "Choose a pickup date" : "Choose a date"}</h2>
            {!calendarReady && calendarFirst && !error && (
              <p role="status">Checking available dates…</p>
            )}
            {!calendarFirst && (
              <p>
                {availabilityMessage("outside_period", {
                  day: date,
                  mode: rental ? "rental" : "session",
                  periodStart,
                  periodEnd,
                  reason: "outside_period",
                  slots: [],
                })}
              </p>
            )}
            {calendarReady &&
              date &&
              (date < periodStart || date > periodEnd) && (
                <p>
                  {availabilityMessage("outside_period", {
                    day: date,
                    mode: rental ? "rental" : "session",
                    periodStart,
                    periodEnd,
                    reason: "outside_period",
                    slots: [],
                  })}
                </p>
              )}
            {calendarReady && days[date]?.reason && (
              <p>{availabilityMessage(days[date].reason, days[date])}</p>
            )}
            {calendarReady && !calendarNext && (
              <p>
                There are no future times for this package in the current
                booking window.
              </p>
            )}
            {calendarNext && (
              <div className="actions">
                <button
                  className="button secondary"
                  onClick={() => selectDate(calendarNext.day)}
                >
                  Select Next Available Date
                </button>
                <span>Next available {nextSlotLabel(calendarNext)}</span>
              </div>
            )}
            {calendarReady &&
              hoursLabel(days[date] ?? calendarNext ?? undefined) && (
                <p>{hoursLabel(days[date] ?? calendarNext ?? undefined)}</p>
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
                  disabled={!days[d] || days[d].reason !== null}
                  aria-pressed={date === d}
                  onClick={() => selectDate(d)}
                >
                  <CalendarDays size={20} />
                  {label(d)}
                  <small>{days[d] ? calendarStatus(days[d].reason) : ""}</small>
                </button>
              ))}
            </div>
          </>
        )}
        {step === 3 && (
          <>
            <h2>{rental ? "Choose a pickup time" : "Choose a start time"}</h2>
            <p>
              {label(date)} · {duration(selected?.minutes || 0)} · IST
            </p>
            {hoursLabel(availability) && <p>{hoursLabel(availability)}</p>}
            {checkingSlots && <SlotSearch />}
            {slotError && <div className="actions"><p role="alert" className="error">{slotError}</p>
              <button type="button" className="button secondary" onClick={() => retrySlots((n) => n + 1)}>Retry time slots</button>
            </div>}
            {!checkingSlots && availability?.reason && <p role="status">{availabilityMessage(availability.reason, availability)}</p>}
            {availability?.next && (
              <div className="actions">
                <button
                  className="button secondary"
                  onClick={() => selectDate(availability.next!.day)}
                >
                  Select Next Available Date
                </button>
                <span>Next available {nextSlotLabel(availability.next)}</span>
              </div>
            )}
            {(["Morning", "Afternoon", "Evening"] as const).map((period, index) => {
              const group = slots.filter((item) => {
                const hour = (new Date(item.starts_at).getUTCHours() + 5 + (new Date(item.starts_at).getUTCMinutes() >= 30 ? 1 : 0)) % 24;
                return (hour < 12 ? 0 : hour < 17 ? 1 : 2) === index;
              });
              return group.length > 0 && <section className="slot-period" key={period}>
                <h3>{period}</h3>
                <div className="slot-grid">{group.map((item) => <button key={item.starts_at} type="button" className="panel"
                  aria-pressed={item.starts_at === slot?.starts_at} disabled={item.state !== "available"}
                  onClick={() => { setSlot(item); go(4); }}>
                  {time(item.starts_at)}
                  <small>{rental ? "Return " + ist(item.ends_at) : "Ends " + time(item.ends_at)}</small>
                </button>)}</div>
              </section>;
            })}
            <form
              className="panel preferred-time"
              onSubmit={(e) => {
                e.preventDefault();
                void useCustomTime();
              }}
            >
              <h3>
                {rental
                  ? "Choose a custom pickup time"
                  : "Choose a custom start time"}
              </h3>
              <label>
                {rental ? "Pickup Time (IST)" : "Start time (IST)"}
                <input
                  type="time"
                  required
                  value={customTime}
                  onChange={(e) => setCustomTime(e.target.value)}
                />
              </label>
              {customEnd && (
                <p>
                  {rental ? "Expected Return " : "Estimated end "}
                  <strong>{ist(customEnd.toISOString())} IST</strong>
                </p>
              )}
              <button
                className="button secondary"
                disabled={loading || !customEnd}
              >
                Check and Select Time
              </button>
            </form>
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
            <fieldset className="delivery-options">
              <legend>Where should we send your ticket and invoice?</legend>
              <div>
                {[
                  ["email", "Email"],
                  ["whatsapp", "WhatsApp"],
                  ["both", "Both"],
                ].map(([value, name]) => (
                  <label
                    key={value}
                    className={customer.delivery === value ? "selected" : ""}
                  >
                    <input
                      type="radio"
                      name="ticket-delivery"
                      checked={customer.delivery === value}
                      onChange={() =>
                        setCustomer({ ...customer, delivery: value })
                      }
                    />
                    {name}
                  </label>
                ))}
              </div>
              <small>
                Your private link appears after confirmation. Choosing WhatsApp
                allows Escape to send your ticket to the mobile number above.
              </small>
            </fieldset>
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
            {replacing && (
              <p role="status">
                The previous checkout is closed. Review the promo and total to
                create a new checkout.
              </p>
            )}
            <form
              className="coupon-form"
              onSubmit={(e) => {
                e.preventDefault();
                void applyCoupon();
              }}
            >
              <label>
                Promo code
                <input
                  value={currentCoupon?.code ?? code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  maxLength={24}
                  readOnly={Boolean(currentCoupon)}
                  disabled={promoBusy}
                />
              </label>
              {currentCoupon ? (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => {
                    setCoupon(null);
                    setCode("");
                    setPromoError("");
                  }}
                >
                  Remove
                </button>
              ) : (
                <button
                  className="button secondary"
                  disabled={promoBusy || !code.trim()}
                >
                  {promoBusy ? "Applying…" : "Apply Promo"}
                </button>
              )}
            </form>
            {currentCoupon && (
              <p className="promo-success" role="status">
                ✓ Promo code applied successfully. You save{" "}
                {money(currentCoupon.discount)}.
              </p>
            )}
            {promoError && (
              <p className="error" role="alert">
                {promoError}
              </p>
            )}
            <dl className="summary">
              <dt>Platform</dt>
              <dd>{platform === "ps5" ? "PlayStation 5" : "PC"}</dd>
              <dt>Plan</dt>
              <dd>
                {selected.name} · {duration(selected.minutes)}
              </dd>
              {rental ? (
                <RentalTimeFields
                  start={slot.starts_at}
                  end={slot.ends_at}
                  minutes={selected.minutes}
                />
              ) : (
                <>
                  <dt>When</dt>
                  <dd>
                    {ist(slot.starts_at)} – {ist(slot.ends_at)} IST
                  </dd>
                </>
              )}
              <dt>Base price</dt>
              <dd>{money(selected.price)}</dd>
              <dt>Discount</dt>
              <dd>
                {money(
                  selected.price -
                    (currentCoupon?.total ?? planTotal(selected)),
                )}
              </dd>
              <dt>Additional charges</dt>
              <dd>₹0</dd>
              <dt>Total</dt>
              <dd>{money(currentCoupon?.total ?? planTotal(selected))}</dd>
            </dl>
            <p>
              {(currentCoupon?.total ?? planTotal(selected)) > 0
                ? checkoutEnabled
                  ? "Continue to checkout to hold this slot and review the payment instructions."
                  : "Online checkout is currently unavailable. Retry when payments are available or contact Escape."
                : "There is no payment due for this booking."}
            </p>
            <div className="actions">
              <button
                className="button"
                disabled={loading || promoBusy}
                onClick={submit}
              >
                {loading
                  ? "Reserving…"
                  : (currentCoupon?.total ?? planTotal(selected)) > 0
                    ? error
                      ? "Retry Checkout"
                      : "Continue to Checkout"
                    : "Submit Booking"}
              </button>
              {(error || !checkoutEnabled) && (
                <Link className="button secondary" href="/contact">
                  Contact Escape
                </Link>
              )}
            </div>
          </>
        )}
      </div>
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
    [result, setResult] = useState<TrackingResult>(),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [activeKey, setActiveKey] = useState("");
  const [syncVersion, setSyncVersion] = useState(0);
  const lastSnapshot = useRef("");
  const active = useRef("");
  const [snapshotState, setSnapshotState] = useState<string>();
  const accessedDocument = useRef("");
  useEffect(() => {
    if (!result?.ticket || !activeKey || accessedDocument.current === activeKey) return;
    const target = new URLSearchParams(window.location.search).get("view");
    const node = target === "invoice" ? document.getElementById("private-invoice-action")
      : target === "ticket" ? document.getElementById("private-ticket-heading") : null;
    if (!node) return;
    accessedDocument.current = activeKey;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  }, [result?.ticket, activeKey]);
  useBookingSync(
    activeKey,
    async (snapshot, signal) => {
      const signature = JSON.stringify([
        snapshot.booking,
        snapshot.gatewayState,
        snapshot.acceptingPayment,
      ]);
      if (signature === lastSnapshot.current) return;
      setSnapshotState(snapshot.state);
      setResult(
        (current) =>
          current && {
            ...current,
            booking: snapshot.booking,
            gatewayState: snapshot.gatewayState,
            checkout: snapshot.acceptingPayment ? current.checkout : null,
            ticket:
              snapshot.booking.payment === "received" &&
              !["cancelled", "rejected", "expired", "no-show"].includes(
                snapshot.booking.status,
              )
                ? current.ticket
                : current.ticket
                  ? {
                      ...current.ticket,
                      state: "cancelled",
                      qr: null,
                      barcode: null,
                    }
                  : null,
          },
      );
      const tracked: TrackingResult = await send(
        { action: "track", key: activeKey },
        signal,
      );
      if (signal.aborted || active.current !== activeKey) return;
      setResult(tracked);
      lastSnapshot.current = signature;
    },
    syncVersion,
  );
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (result?.booking.status !== "started") return;
    const tick = () => setNow(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [result?.booking.status]);
  async function downloadInvoice() {
    setError("");
    try {
      await saveInvoice(activeKey, result?.ticket?.invoice ?? "escape-invoice");
    } catch (error) {
      setError((error as Error).message);
    }
  }
  async function lookup(k: string) {
    setBusy(true);
    setError("");
    setResult(undefined);
    const ref = k.trim().split("#").at(-1) ?? "";
    if (/^ESC-[A-Z0-9-]+$/i.test(ref)) {
      active.current = "";
      setActiveKey("");
      setBusy(false);
      setError("To use a booking reference, verify your email in Find my bookings and search for the reference.");
      return;
    }
    active.current = ref;
    setActiveKey("");
    setSnapshotState(undefined);
    lastSnapshot.current = "";
    try {
      const tracked = await send({ action: "track", key: ref });
      if (active.current !== ref) return;
      setResult(tracked);
      lastSnapshot.current = JSON.stringify([
        tracked.booking,
        tracked.gatewayState,
        Boolean(tracked.checkout),
      ]);
      if (tracked.ticket?.state === "available") playArenaSound("ticket");
      setActiveKey(ref);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    function trackHash() {
      const value = window.location.hash.slice(1);
      if (/^[a-f0-9]{64}$/i.test(value) && active.current !== value) {
        setKey(value);
        void lookup(value);
      }
    }
    trackHash();
    window.addEventListener("hashchange", trackHash);
    return () => {
      window.removeEventListener("hashchange", trackHash);
      active.current = "";
    };
  }, []);
  return (
    <div className="panel booking-panel tracking-portal">
      <form
        className="tracking-lookup"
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
      <p>Have a booking reference? <a className="text-link" href="#find-bookings">Verify your email to search your bookings</a>.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <BookingStop booking={result.booking} state={snapshotState} />
          <Summary b={result.booking} />
          <PaymentReview status={result.gatewayState} />
          {result.ticket && (
            <article className="checkout-card digital-ticket premium-ticket">
              <div className="ticket-cover">
                <img
                  src={passArtwork(
                    result.booking.plan_id,
                    result.booking.platform,
                  )}
                  alt=""
                  width={640}
                  height={360}
                  loading="lazy"
                />
              </div>
              <div className="ticket-description">
                <span className="eyebrow">ESCAPE GAMING ARENA</span>
                <h3 id="private-ticket-heading" tabIndex={-1}>
                  {result.booking.booking_mode === "rental"
                    ? "Take-Home PS5 Pickup Ticket"
                    : "Digital Gaming Ticket"}
                </h3>
                <p>
                  <strong>{result.booking.plan_name}</strong> ·{" "}
                  {result.booking.name}
                </p>
                <BookingSchedule booking={result.booking} />
                <p>Invoice {result.ticket.invoice}</p>
                <p>
                  Valid until {ist(result.ticket.expires)} IST ·{" "}
                  <StatusPill value={result.ticket.state} />
                </p>
                {result.ticket.state === "available" && (
                  <p>
                    {result.booking.booking_mode === "rental"
                      ? "Show this private QR when you collect the console. Staff record the handover and return."
                      : "Show the private QR at check-in. Include the QR if you take a screenshot. Staff can redeem the ticket once during your scheduled window."}
                  </p>
                )}
                <div className="ticket-actions" aria-label="Ticket downloads">
                  {result.ticket.state === "available" && (
                    <button
                      className="button ticket-primary"
                      onClick={() =>
                        void saveInvoice(
                          activeKey,
                          result.booking.reference + "-ticket",
                          "ticket pdf",
                        ).catch((e) => setError(e.message))
                      }
                    >
                      <Ticket size={17} /> Download Gaming Ticket
                    </button>
                  )}
                  <button
                    className="button secondary"
                    id="private-invoice-action"
                    onClick={() => void downloadInvoice()}
                  >
                    <FileDown size={17} /> Download PDF Invoice
                  </button>
                  {result.ticket.qr && (
                    <a
                      className="button secondary"
                      download={result.booking.reference + "-ticket.png"}
                      href={result.ticket.qr}
                    >
                      <QrCode size={17} /> Save Ticket QR
                    </a>
                  )}
                </div>
              </div>
              <div className="ticket-codes">
                {result.ticket.qr && (
                  <img
                    className="ticket-checkin-qr"
                    src={result.ticket.qr}
                    width={176}
                    height={176}
                    alt="Private gaming ticket QR code"
                  />
                )}
                {result.ticket.barcode && (
                  <>
                    <img
                      className="ticket-checkin-barcode"
                      src={result.ticket.barcode}
                      width={390}
                      height={56}
                      alt="Gaming ticket barcode for check-in"
                    />
                    <a
                      className="button secondary"
                      download={result.booking.reference + "-barcode.png"}
                      href={result.ticket.barcode}
                    >
                      <ScanBarcode size={17} /> Save full-size barcode
                    </a>
                  </>
                )}
              </div>
            </article>
          )}
          {result.ticket?.state === "available" && (
            <TicketDelivery
              booking={result.booking}
              trackingKey={activeKey}
              capabilities={result.delivery}
            />
          )}

          {result.booking.status === "started" &&
            result.booking.session_end &&
            now > 0 && (
              <p className="payment-state">
                {result.booking.session_paused_at
                  ? "Session paused · "
                  : "Session active · "}
                {Math.max(
                  0,
                  Math.ceil(
                    (Date.parse(result.booking.session_end) -
                      (result.booking.session_paused_at
                        ? Date.parse(result.booking.session_paused_at)
                        : now)) /
                      60000,
                  ),
                )}{" "}
                min remaining
              </p>
            )}

          {result.checkout && (
            <CheckoutCard
              details={result.checkout}
              total={result.booking.total}
              expires={result.booking.checkout_expires_at}
              check={(checkProvider) =>
                send({
                  action: "gateway status",
                  key: activeKey,
                  checkProvider,
                })
              }
              bookingSync
              complete={() => setSyncVersion((n) => n + 1)}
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
