"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  RefreshCw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { money } from "../lib/content";
import { claimPaymentSilence } from "./arena-audio";
import { playArenaSound } from "../lib/arena-sound";

export type CheckoutDetails = {
  mode: "test" | "upi" | "gateway";
  uri: string | null;
  qr: string | null;
  payable?: number;
  serverTime?: number;
};

export function CheckoutCard({
  details,
  total,
  expires,
  submit,
  check,
  complete,
  bookingSync = false,
}: {
  details: CheckoutDetails;
  total: number;
  expires: string;
  submit: (reference: string) => Promise<void>;
  check?: (
    checkProvider: boolean,
  ) => Promise<{ state: string; checkedAt?: string }>;
  complete?: (state: string) => void;
  bookingSync?: boolean;
}) {
  const [now, setNow] = useState(0);
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const clientStart = performance.now();
    const serverStart = details.serverTime ?? Date.now();
    const tick = () => setNow(serverStart + performance.now() - clientStart);
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [details.serverTime]);
  const callbacks = useRef({ check, complete });
  useEffect(() => {
    callbacks.current = { check, complete };
  }, [check, complete]);
  useEffect(() => {
    if (details.mode === "gateway") return claimPaymentSilence();
  }, [details.mode]);
  const sounded = useRef(new Set<string>());
  const cue = (state: string) => {
    if (sounded.current.has(state)) return;
    sounded.current.add(state);
    playArenaSound(state === "verified" ? "success" : "attention");
  };
  const [state, setState] = useState("pending");
  const [lastChecked, setLastChecked] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef({ local: false, provider: false, terminal: false });
  const verify = useCallback(
    async (provider: boolean, manual = false) => {
      const requests = running.current;
      const slot = provider ? "provider" : "local";
      if (requests.terminal) return;
      if (requests[slot]) {
        if (manual) setMessage("A provider check is already in progress.");
        return;
      }
      requests[slot] = true;
      if (manual) {
        setChecking(true);
        setMessage("");
      }
      try {
        const next = await callbacks.current.check?.(provider);
        if (!next || requests.terminal) return;
        setLastChecked(next.checkedAt ?? new Date().toISOString());
        if (next.state === "expired") {
          setState("expired");
          cue("expired");
          if (manual)
            setMessage(
              "The payment window has closed. If money left your account, contact Escape with your booking reference.",
            );
        } else if (next.state !== "pending") {
          requests.terminal = true;
          setState(next.state);
          if (!bookingSync || next.state !== "verified") cue(next.state);
          callbacks.current.complete?.(next.state);
        } else if (manual)
          setMessage(
            "Payment is still being verified. This page will keep checking.",
          );
      } catch {
        if (manual)
          setMessage(
            "Still waiting for the payment provider. Try again in a few seconds.",
          );
      } finally {
        requests[slot] = false;
        if (manual) setChecking(false);
      }
    },
    [bookingSync],
  );
  useEffect(() => {
    if (details.mode !== "gateway") return;
    const began = performance.now();
    const pollUntil =
      began + Date.parse(expires) - (details.serverTime ?? Date.now()) + 30000;
    let timer: ReturnType<typeof setTimeout>;
    let providerTimer: ReturnType<typeof setTimeout>;
    function localPoll() {
      if (running.current.terminal || performance.now() > pollUntil) return;
      if (!document.hidden) void verify(false);
      timer = setTimeout(
        localPoll,
        performance.now() - began < 90_000 ? 2000 : 5000,
      );
    }
    function fallbackPoll() {
      if (running.current.terminal || performance.now() > pollUntil) return;
      if (!document.hidden) void verify(true);
      providerTimer = setTimeout(
        fallbackPoll,
        bookingSync
          ? 15000
          : performance.now() - began < 90_000
            ? 5500
            : 10_000,
      );
    }
    const visible = () => {
      if (!document.hidden) {
        if (!bookingSync) {
          void verify(false);
          void verify(true);
        }
      }
    };
    if (!bookingSync) timer = setTimeout(localPoll, 1000);
    providerTimer = setTimeout(fallbackPoll, bookingSync ? 12000 : 5500);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearTimeout(timer);
      clearTimeout(providerTimer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [details.mode, details.serverTime, expires, verify, bookingSync]);
  const presentationStart = useRef(details.serverTime ?? Date.now());
  const windowSeconds = Math.max(
    1,
    Math.ceil((Date.parse(expires) - presentationStart.current) / 1000),
  );
  const remaining = Math.max(0, Math.ceil((Date.parse(expires) - now) / 1000));
  const payable = details.payable ?? total;
  const expired = state === "expired" || (now > 0 && remaining === 0);
  useEffect(() => {
    if (expired && details.mode === "gateway") cue("expired");
  }, [expired, details.mode]);
  return (
    <section className="checkout-card">
      <div className="checkout-head">
        <span className="checkout-icon">
          <CreditCard />
        </span>
        <div>
          <h3>{details.mode === "test" ? "Test checkout" : "Pay using UPI"}</h3>
          <p>Amount due</p>
        </div>
        <strong>{money(payable)}</strong>
      </div>
      {details.mode === "gateway" && payable > total && (
        <p>
          Booking total {money(total)}. The UPI amount includes a FamGateway
          routing adjustment of {money(payable - total)}.
        </p>
      )}
      {state === "verified" ? (
        <div className="payment-success" role="status">
          <CheckCircle2 size={26} />
          <div>
            <strong>Payment verified</strong>
            <p>Your booking is confirmed.</p>
          </div>
        </div>
      ) : state === "review" ? (
        <p role="status">
          Payment reached Escape and needs review. Keep your private booking
          link and contact staff before paying again.
        </p>
      ) : ["cancelled", "rejected", "refunded", "no-show"].includes(state) ? (
        <p role="status">
          This checkout has closed. Please do not make a payment.
        </p>
      ) : expired ? (
        <div className="checkout-expired">
          <TriangleAlert
            className="warning-emblem"
            aria-hidden="true"
            size={27}
          />
          <h4>Payment window expired</h4>
          <p role="alert">
            Your payment window expired. If you already paid, contact Escape
            with your booking reference.
          </p>
          <Link className="button secondary" href="/book">
            Choose Another Slot
          </Link>
          {details.mode === "gateway" && (
            <button
              className="button secondary"
              type="button"
              disabled={checking}
              onClick={() => void verify(true, true)}
            >
              {checking ? "Checking…" : "I already paid"}
            </button>
          )}
        </div>
      ) : (
        <>
          {now > 0 && (
            <div className="checkout-timer">
              <p>
                Slot held for{" "}
                <strong>
                  {Math.floor(remaining / 60)}:
                  {String(remaining % 60).padStart(2, "0")}
                </strong>
              </p>
              <progress
                aria-label="Payment window remaining"
                max={windowSeconds}
                value={Math.min(remaining, windowSeconds)}
              />
            </div>
          )}
          {details.mode === "test" ? (
            <p>
              Preview only. Enter any 12 digits to test the payment review in
              the admin panel.
            </p>
          ) : (
            <div className="checkout-pay">
              {details.qr && (
                <img
                  src={details.qr}
                  width={160}
                  height={160}
                  alt="Scan this QR code in your UPI app"
                />
              )}
              <div>
                <p>
                  Scan the code in your UPI app or open the app on this device.
                  Check the recipient and amount before sending.
                </p>
                {details.uri && (
                  <a className="button" href={details.uri}>
                    Open UPI app
                  </a>
                )}
              </div>
            </div>
          )}
          {details.mode === "gateway" ? (
            <div className="payment-awaiting">
              <div className="payment-state" role="status">
                <span className="payment-spinner" aria-hidden="true" />
                <strong>Waiting for payment confirmation</strong>
              </div>
              <p>
                Do not close this page. Keep it open after approving payment in
                your UPI app.
              </p>
              <p className="last-check">
                {lastChecked
                  ? "Last checked at " +
                    new Date(lastChecked).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })
                  : "We’ll check automatically."}
              </p>
              <button
                className="button secondary"
                type="button"
                disabled={checking}
                onClick={() => void verify(true, true)}
              >
                <RefreshCw size={16} />{" "}
                {checking ? "Checking payment…" : "I already paid"}
              </button>
            </div>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError("");
                try {
                  await submit(reference);
                } catch (error) {
                  setError((error as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label>
                12-digit UPI reference (UTR)
                <input
                  required
                  inputMode="numeric"
                  autoComplete="off"
                  pattern="[0-9]{12}"
                  maxLength={12}
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                />
              </label>
              <button className="button" disabled={busy}>
                {busy ? "Submitting…" : "Submit for verification"}
              </button>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
            </form>
          )}
        </>
      )}
      {message && <p role="status">{message}</p>}
      <Link className="text-link" href="/contact">
        Payment help
      </Link>
      <p className="checkout-foot">
        <ShieldCheck size={16} />{" "}
        {details.mode === "gateway"
          ? "Your invoice and ticket unlock after Escape verifies your payment."
          : "Escape confirms your booking after checking the received transfer."}
      </p>
    </section>
  );
}
