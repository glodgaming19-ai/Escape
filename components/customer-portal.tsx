"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  ArrowRight,
  CalendarPlus,
  Clock3,
  FileDown,
  MessageCircle,
  QrCode,
  RotateCcw,
  ScanBarcode,
  Search,
  Send,
  ShieldCheck,
  Ticket,
  X,
} from "lucide-react";
import { duration, ist, money } from "../lib/content";
import { passArtwork, paymentStatus } from "../lib/payment-display";
import { rentalStatus } from "../lib/availability";
import { CheckoutCard, type CheckoutDetails } from "./checkout-card";
import { StatusPill } from "./status-pill";

type Booking = {
  id: string;
  reference: string;
  plan_id: string;
  plan_name: string;
  platform: string;
  booking_mode?: string;
  starts_at: string;
  ends_at: string;
  total: number;
  paid_amount?: number | null;
  name?: string;
  minutes: number;
  status: string;
  payment: string;
  checkout_expires_at?: string;
  rental_collected_at?: string;
  rental_returned_at?: string;
};
type Detail = {
  booking: Booking;
  checkout: CheckoutDetails | null;
  ticket: {
    state: string;
    expires: string;
    qr: string | null;
    barcode: string | null;
  } | null;
  gatewayState?: string;
};
type Account = {
  emailConfigured: boolean;
  session: { email: string; expires_at: string } | null;
  bookings?: Booking[];
  giveaway?: { status: string };
};
const filters = [
  "Upcoming",
  "Pending payment",
  "Under review",
  "Active",
  "Completed",
  "Cancelled",
  "Refunded",
  "All bookings",
] as const;
const cancelled = ["cancelled", "expired", "rejected", "no-show"];
const active = (b: Booking) =>
  b.status === "started" ||
  Boolean(b.rental_collected_at && !b.rental_returned_at);
const upcoming = (b: Booking, now: number) =>
  ["confirmed", "ready", "rescheduled"].includes(b.status) &&
  b.payment === "received" &&
  Date.parse(b.starts_at) > now;
const matches = (b: Booking, filter: (typeof filters)[number], now: number) => {
  switch (filter) {
    case "Upcoming":
      return upcoming(b, now);
    case "Pending payment":
      return b.payment === "unpaid" && b.status === "pending";
    case "Under review":
      return b.status === "under review";
    case "Active":
      return active(b);
    case "Completed":
      return b.status === "completed" || Boolean(b.rental_returned_at);
    case "Cancelled":
      return cancelled.includes(b.status);
    case "Refunded":
      return b.payment === "refunded";
    default:
      return true;
  }
};

const shortDate = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeZone: "Asia/Kolkata",
});
const shortTime = new Intl.DateTimeFormat("en-IN", {
  timeStyle: "short",
  timeZone: "Asia/Kolkata",
});
function schedule(booking: Booking) {
  const start = new Date(booking.starts_at);
  const end = new Date(booking.ends_at);
  const sameDay = shortDate.format(start) === shortDate.format(end);
  return booking.booking_mode === "rental"
    ? "Pickup " +
        ist(booking.starts_at) +
        " · Return " +
        ist(booking.ends_at) +
        " IST"
    : shortDate.format(start) +
        " · " +
        shortTime.format(start) +
        "–" +
        (sameDay ? shortTime.format(end) : ist(booking.ends_at)) +
        " IST";
}
function reveal(element: HTMLElement, focus: HTMLElement) {
  focus.focus({ preventScroll: true });
  element.scrollIntoView({
    block: "start",
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
}

async function json<T>(response: Response): Promise<T> {
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "The request could not be completed.");
  return data as T;
}
const post = (url: string, body: object, signal?: AbortSignal) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });

function saveFile(blob: Blob, name: string) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

export function CustomerPortal() {
  const [account, setAccount] = useState<Account>();
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeRequested, requestCode] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<(typeof filters)[number]>("Upcoming");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState<Detail>();
  const [loadingDetail, setLoadingDetail] = useState(false);
  const detailRequest = useRef<AbortController | null>(null);
  const generation = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const origin = useRef<HTMLElement | null>(null);
  const scrollTo = useRef<string | null>(null);

  useEffect(() => {
    if (
      !detail ||
      detail.booking.id !== scrollTo.current ||
      !workspace.current ||
      !heading.current
    )
      return;
    scrollTo.current = null;
    reveal(workspace.current, heading.current);
  }, [detail]);

  function closeBooking() {
    detailRequest.current?.abort();
    scrollTo.current = null;
    setSelected("");
    setDetail(undefined);
    setLoadingDetail(false);
    const target = origin.current;
    origin.current = null;
    if (target?.isConnected)
      requestAnimationFrame(() => {
        if (!target.isConnected) return;
        target.focus({ preventScroll: true });
        target.scrollIntoView({
          block: "center",
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
        });
      });
  }

  function clearPrivate() {
    generation.current++;
    origin.current = null;
    scrollTo.current = null;
    detailRequest.current?.abort();
    setAccount(
      (previous) =>
        previous && {
          ...previous,
          session: null,
          bookings: undefined,
          giveaway: undefined,
        },
    );
    setDetail(undefined);
    setSelected("");
    setLoadingDetail(false);
    setQuery("");
    setCode("");
    requestCode(false);
  }
  async function refresh(signal?: AbortSignal) {
    const current = generation.current;
    const response = await fetch("/api/customer", {
      cache: "no-store",
      signal,
    });
    const data = await json<Account>(response);
    if (!signal?.aborted && current === generation.current) setAccount(data);
    return data;
  }
  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal).catch((cause) => {
      if (!controller.signal.aborted) setError(cause.message);
    });
    return () => {
      controller.abort();
      detailRequest.current?.abort();
    };
  }, []);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(
      tick,
      account?.session || codeRequested ? 1000 : 30000,
    );
    return () => clearInterval(timer);
  }, [account?.session, codeRequested]);
  const expiry = account?.session ? Date.parse(account.session.expires_at) : 0;
  useEffect(() => {
    if (!expiry) return;
    const checkExpiry = () => {
      if (Date.now() < expiry) return;
      clearPrivate();
      setMessage("Your verified session expired. Verify your email again.");
    };
    const timer = setTimeout(checkExpiry, Math.max(0, expiry - Date.now()));
    document.addEventListener("visibilitychange", checkExpiry);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkExpiry);
    };
  }, [expiry]);

  async function verify(action: "request" | "verify") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await json(
        await post("/api/customer", {
          action,
          email,
          ...(action === "verify" ? { code } : {}),
        }),
      );
      if (action === "request") {
        requestCode(true);
        setResendAt(Date.now() + 60000);
        setMessage(
          "If the address can receive mail, check your inbox for a code. The code expires after 10 minutes.",
        );
      } else {
        requestCode(false);
        setCode("");
        setEmail("");
        const current = await refresh();
        if (!current.session)
          throw Error(
            "The verified session could not be opened. Please try again.",
          );
        setMessage("Email verified.");
      }
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function requestBooking(
    action: string,
    id: string,
    fields?: object,
    signal?: AbortSignal,
  ) {
    const response = await post(
      "/api/arena",
      { action, booking: id, ...fields },
      signal,
    );
    if (response.status === 401) {
      clearPrivate();
      throw Error("Your verified session has expired. Sign in again.");
    }
    return response;
  }
  async function openBooking(id: string, from?: HTMLElement) {
    if (from) {
      origin.current = from;
      scrollTo.current = id;
    }
    detailRequest.current?.abort();
    const controller = new AbortController();
    detailRequest.current = controller;
    setSelected(id);
    setDetail(undefined);
    setLoadingDetail(true);
    setError("");
    try {
      const result = await json<Detail>(
        await requestBooking("track", id, undefined, controller.signal),
      );
      if (!controller.signal.aborted) setDetail(result);
    } catch (cause) {
      if (!controller.signal.aborted) setError((cause as Error).message);
    } finally {
      if (!controller.signal.aborted) setLoadingDetail(false);
    }
  }
  async function download(action: "invoice" | "ticket pdf", booking: Booking) {
    try {
      const response = await requestBooking(action, booking.id);
      if (!response.ok) await json(response);
      const documentBytes = await response.blob();
      if (Date.now() >= expiry) return;
      saveFile(
        documentBytes,
        booking.reference +
          (action === "invoice" ? "-invoice.pdf" : "-ticket.pdf"),
      );
    } catch (cause) {
      setError((cause as Error).message);
    }
  }
  const copy = (account?.bookings ?? []).filter(
    (b) =>
      matches(b, filter, now) &&
      (b.reference + " " + b.plan_name)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const next = (account?.bookings ?? [])
    .filter((b) => upcoming(b, now))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
  const minutesUntilNext =
    next && now
      ? Math.max(0, Math.ceil((Date.parse(next.starts_at) - now) / 60000))
      : 0;
  const startsIn =
    minutesUntilNext >= 1440
      ? Math.ceil(minutesUntilNext / 1440) + "d"
      : minutesUntilNext >= 60
        ? Math.floor(minutesUntilNext / 60) +
          "h " +
          (minutesUntilNext % 60) +
          "m"
        : minutesUntilNext
          ? minutesUntilNext + "m"
          : "";
  const signedIn = Boolean(account?.session && (!now || now < expiry));

  return (
    <section
      className="panel customer-portal stack"
      aria-labelledby="find-bookings"
    >
      <header>
        <h2 id="find-bookings">Find my bookings</h2>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {!account && !error && (
        <div role="status" className="slot-search">
          <span>Checking verification options…</span>
        </div>
      )}
      {!account && error && (
        <button
          className="button secondary"
          onClick={() => {
            setError("");
            void refresh().catch((cause) => setError(cause.message));
          }}
        >
          Retry
        </button>
      )}
      {account && !signedIn && (
        <div className="stack">
          <p>
            Verify the email address used for your booking to see your
            reservations and eligible tickets.
          </p>
          {account.emailConfigured ? (
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                void verify(codeRequested ? "verify" : "request");
              }}
            >
              <label>
                Booking email
                <input
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  value={email}
                  readOnly={codeRequested}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              {codeRequested && (
                <label>
                  Verification code
                  <input
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>
              )}
              <div className="actions">
                <button className="button" disabled={busy}>
                  {codeRequested ? "Verify email" : "Send verification code"}
                </button>
                {codeRequested && (
                  <>
                    <button
                      type="button"
                      className="button secondary"
                      disabled={busy || now < resendAt}
                      onClick={() => void verify("request")}
                    >
                      {now < resendAt
                        ? "Resend in " +
                          Math.ceil((resendAt - now) / 1000) +
                          "s"
                        : "Resend code"}
                    </button>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => {
                        requestCode(false);
                        setCode("");
                        setMessage("");
                      }}
                    >
                      Use another email
                    </button>
                  </>
                )}
              </div>
            </form>
          ) : (
            <p>
              Email verification is not configured. Use your private tracking
              link or contact Escape.
            </p>
          )}
          <p>Mobile verification is not configured.</p>
        </div>
      )}
      {signedIn && (
        <>
          <div className="customer-session">
            <span>
              <ShieldCheck size={18} /> Verified as {account?.session?.email}
            </span>
            <button
              className="button secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await json(await post("/api/customer", { action: "logout" }));
                  clearPrivate();
                  setMessage("Your session has ended.");
                } catch (cause) {
                  setError((cause as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              End session
            </button>
          </div>
          {next && (
            <div className="booking-cart">
              <div>
                <strong>Next booking · {next.plan_name}</strong>
                <small>
                  {ist(next.starts_at)} IST
                  {startsIn ? " · Starts in " + startsIn : ""}
                </small>
              </div>
              <button
                className="button secondary"
                onClick={(event) =>
                  void openBooking(next.id, event.currentTarget)
                }
              >
                Open next booking
              </button>
            </div>
          )}
          {account?.giveaway && (
            <p>
              Lucky Draw entry <StatusPill value={account.giveaway.status} />
            </p>
          )}
          <div className="custom-grid">
            <label>
              Show bookings
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as typeof filter)}
              >
                {filters.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Search bookings
              <input
                type="search"
                placeholder="Reference or package"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>
          {loadingDetail && (
            <div className="slot-search" role="status">
              Loading booking details…
            </div>
          )}
          {detail && selected === detail.booking.id && (
            <section
              className="panel customer-detail"
              key={detail.booking.id}
              ref={workspace}
              id="customer-detail"
              aria-labelledby="customer-detail-title"
            >
              <div className="customer-detail-head">
                <span className="eyebrow">Booking details</span>
                <button className="button secondary" onClick={closeBooking}>
                  <X size={16} /> Close details
                </button>
              </div>
              <div className="customer-detail-workspace">
                <div className="customer-detail-info">
                  <Image
                    src={passArtwork(
                      detail.booking.plan_id,
                      detail.booking.platform,
                    )}
                    alt=""
                    width={640}
                    height={360}
                    sizes="(max-width: 600px) 85vw, 520px"
                    className="customer-detail-art"
                  />
                  <div>
                    <h3 ref={heading} id="customer-detail-title" tabIndex={-1}>
                      {detail.booking.plan_name}
                    </h3>
                    <p className="customer-reference">
                      {detail.booking.reference}
                    </p>
                    {detail.booking.name && (
                      <p>
                        Booked for <strong>{detail.booking.name}</strong>
                      </p>
                    )}
                  </div>
                  <p className="customer-schedule">
                    <Clock3 size={16} /> {schedule(detail.booking)}
                  </p>
                  <p>
                    {detail.booking.platform.toUpperCase()} ·{" "}
                    {duration(detail.booking.minutes)}
                  </p>
                  <div className="actions">
                    <StatusPill value={detail.booking.status} />
                    <StatusPill value={paymentStatus(detail.booking)} />
                  </div>
                  <div className="customer-amount">
                    <small>
                      {detail.booking.paid_amount != null
                        ? "Amount received"
                        : "Booking total"}
                    </small>
                    <strong>
                      {money(
                        detail.booking.paid_amount ?? detail.booking.total,
                      )}
                    </strong>
                  </div>
                </div>
                <aside
                  className="customer-admission"
                  aria-label="Gaming ticket"
                >
                  <h4>
                    <Ticket size={18} /> Digital gaming ticket
                  </h4>
                  {detail.ticket?.qr ? (
                    <>
                      <div className="admission-qr">
                        <img
                          src={detail.ticket.qr}
                          width={180}
                          height={180}
                          alt="Private gaming ticket QR code"
                        />
                      </div>
                      <p>
                        Show this QR to Escape staff at{" "}
                        {detail.booking.booking_mode === "rental"
                          ? "pickup"
                          : "check-in"}
                        . Keep it private.
                      </p>
                    </>
                  ) : (
                    <p>
                      {detail.ticket
                        ? "This ticket is not available for check-in."
                        : "Your ticket is available after the booking is confirmed."}
                    </p>
                  )}
                  {detail.ticket && (
                    <>
                      {detail.ticket.state === "available" && (
                        <p>Valid until {ist(detail.ticket.expires)} IST</p>
                      )}
                      <StatusPill value={detail.ticket.state} />
                    </>
                  )}
                  {detail.ticket?.barcode && (
                    <details className="customer-barcode">
                      <summary>Show admission barcode</summary>
                      <img
                        src={detail.ticket.barcode}
                        width={390}
                        height={56}
                        alt="Gaming ticket barcode for check-in"
                      />
                    </details>
                  )}
                </aside>
              </div>
              {detail.gatewayState === "review" && (
                <p>
                  Escape is reviewing the payment. Contact support if you need
                  an update.
                </p>
              )}
              {detail.booking.payment === "refunded" && (
                <p>This payment is marked as refunded.</p>
              )}
              {detail.checkout && detail.booking.checkout_expires_at && (
                <CheckoutCard
                  key={detail.booking.id}
                  details={detail.checkout}
                  expires={detail.booking.checkout_expires_at}
                  total={detail.booking.total}
                  submit={async (reference) => {
                    await json(
                      await requestBooking("payment", detail.booking.id, {
                        reference,
                      }),
                    );
                    void openBooking(detail.booking.id);
                  }}
                  check={async (checkProvider) =>
                    json(
                      await requestBooking(
                        "gateway status",
                        detail.booking.id,
                        { checkProvider },
                      ),
                    )
                  }
                  complete={() => {
                    void openBooking(detail.booking.id);
                    void refresh().catch(() => {});
                  }}
                />
              )}
              {detail.ticket && (
                <div
                  className="actions customer-detail-actions"
                  aria-label="Documents"
                >
                  <button
                    className="button secondary"
                    onClick={() => void download("invoice", detail.booking)}
                  >
                    <FileDown size={17} /> Download invoice
                  </button>
                  {detail.ticket.state === "available" && (
                    <>
                      <button
                        className="button"
                        onClick={() =>
                          void download("ticket pdf", detail.booking)
                        }
                      >
                        <Ticket size={17} /> Download gaming pass
                      </button>
                      {detail.ticket.qr && (
                        <a
                          className="button secondary"
                          href={detail.ticket.qr}
                          download={detail.booking.reference + "-qr.png"}
                        >
                          <QrCode size={17} /> Save ticket QR
                        </a>
                      )}
                      {detail.ticket.barcode && (
                        <a
                          className="button secondary"
                          href={detail.ticket.barcode}
                          download={detail.booking.reference + "-barcode.png"}
                        >
                          <ScanBarcode size={17} /> Save barcode
                        </a>
                      )}
                      <button
                        className="button secondary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setError("");
                          try {
                            await json(
                              await requestBooking(
                                "change",
                                detail.booking.id,
                                {
                                  kind: "delivery",
                                  message:
                                    "Please review a ticket delivery request through an authorized channel for " +
                                    detail.booking.reference +
                                    ".",
                                },
                              ),
                            );
                            setMessage(
                              "Delivery request sent to Escape staff.",
                            );
                          } catch (cause) {
                            setError((cause as Error).message);
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        <Send size={17} /> Request ticket delivery
                      </button>
                    </>
                  )}
                </div>
              )}
              <div
                className="actions customer-detail-actions"
                aria-label="Manage booking"
              >
                <Link href="/contact" className="button secondary">
                  <MessageCircle size={17} /> Contact support
                </Link>
                <Link
                  href={
                    "/book?plan=" + encodeURIComponent(detail.booking.plan_id)
                  }
                  className="button outline"
                >
                  <RotateCcw size={17} /> Book again
                </Link>
                {upcoming(detail.booking, now) && (
                  <button
                    className="button secondary"
                    onClick={() => {
                      const stamp = (input: string) =>
                        new Date(input)
                          .toISOString()
                          .replace(/[-:]/g, "")
                          .split(".")[0] + "Z";
                      const lines = [
                        "BEGIN:VCALENDAR",
                        "VERSION:2.0",
                        "PRODID:-//Escape Gaming Arena//Booking//EN",
                        "BEGIN:VEVENT",
                        "UID:" + detail.booking.id + "@escape",
                        "DTSTAMP:" + stamp(new Date().toISOString()),
                        "DTSTART:" + stamp(detail.booking.starts_at),
                        "DTEND:" + stamp(detail.booking.ends_at),
                        "SUMMARY:Escape Gaming Arena booking",
                        "END:VEVENT",
                        "END:VCALENDAR",
                      ];
                      saveFile(
                        new Blob([lines.join("\r\n") + "\r\n"], {
                          type: "text/calendar",
                        }),
                        detail.booking.reference + ".ics",
                      );
                    }}
                  >
                    <CalendarPlus size={17} /> Add to calendar
                  </button>
                )}
              </div>
            </section>
          )}
          <div className="customer-bookings">
            {copy.map((booking) => (
              <article
                className="panel customer-booking-card"
                key={booking.id}
                data-selected={selected === booking.id || undefined}
              >
                <Image
                  src={passArtwork(booking.plan_id, booking.platform)}
                  alt=""
                  width={160}
                  height={105}
                  sizes="(max-width: 520px) 68px, (max-width: 820px) 105px, 158px"
                  className="customer-booking-img"
                />
                <div className="customer-card-copy">
                  <p className="customer-reference">{booking.reference}</p>
                  <h3>{booking.plan_name}</h3>
                  <p>
                    {booking.platform.toUpperCase()} ·{" "}
                    {duration(booking.minutes)}
                  </p>
                  <p className="customer-schedule">
                    <Clock3 size={15} /> {schedule(booking)}
                  </p>
                </div>
                <div className="customer-card-actions">
                  <div className="actions customer-card-status">
                    <StatusPill
                      value={
                        booking.booking_mode === "rental"
                          ? rentalStatus(booking, now)
                          : booking.status
                      }
                    />
                    <StatusPill value={paymentStatus(booking)} />
                  </div>
                  <div className="customer-amount">
                    <small>
                      {booking.paid_amount != null
                        ? "Amount received"
                        : "Booking total"}
                    </small>
                    <strong>
                      {money(booking.paid_amount ?? booking.total)}
                    </strong>
                  </div>
                  <button
                    className="button secondary"
                    aria-controls={
                      selected === booking.id && detail
                        ? "customer-detail"
                        : undefined
                    }
                    aria-expanded={selected === booking.id && Boolean(detail)}
                    onClick={(event) =>
                      void openBooking(booking.id, event.currentTarget)
                    }
                  >
                    {booking.payment === "unpaid" &&
                    booking.status === "pending"
                      ? "View booking and payment"
                      : "View booking details"}{" "}
                    <ArrowRight size={16} />
                  </button>
                </div>
              </article>
            ))}
          </div>
          {!copy.length && (
            <p>
              {(account?.bookings ?? []).length
                ? "No bookings match this filter."
                : "No bookings are linked to this verified email."}
            </p>
          )}
        </>
      )}
    </section>
  );
}
