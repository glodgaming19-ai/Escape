"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { CreditCard, ShieldCheck } from "lucide-react";
import { money } from "../lib/content";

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
}: {
  details: CheckoutDetails;
  total: number;
  expires: string;
  submit: (reference: string) => Promise<void>;
  check?: () => Promise<string>;
  complete?: (state: string) => void;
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
  const [state, setState] = useState("pending");
  useEffect(() => {
    if (details.mode !== "gateway") return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const pollUntil =
      performance.now() +
      Date.parse(expires) -
      (details.serverTime ?? Date.now()) +
      30000;
    async function poll() {
      if (stopped) return;
      try {
        const next = await callbacks.current.check?.();
        if (!stopped && next && next !== "pending") {
          setState(next);
          callbacks.current.complete?.(next);
          return;
        }
      } catch {}
      if (!stopped && performance.now() < pollUntil)
        timer = setTimeout(poll, 5000);
    }
    timer = setTimeout(poll, 5000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [details.mode, details.serverTime, expires]);
  const remaining = Math.max(0, Math.ceil((Date.parse(expires) - now) / 1000));
  const payable = details.payable ?? total;
  const expired = state === "expired" || (now > 0 && remaining === 0);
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
        <p className="payment-state" role="status">
          Payment verified. Your ticket is ready.
        </p>
      ) : state === "review" ? (
        <p role="status">
          Payment reached Escape and needs review. Keep your private booking
          link and contact staff before paying again.
        </p>
      ) : expired ? (
        <div>
          <p role="alert">
            Your payment window expired. If you already paid, contact Escape
            with your booking reference.
          </p>
          <Link className="button secondary" href="/book">
            Choose Another Slot
          </Link>
        </div>
      ) : (
        <>
          {now > 0 && (
            <p className="checkout-timer">
              Slot held for {Math.floor(remaining / 60)}:
              {String(remaining % 60).padStart(2, "0")}
            </p>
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
            <p role="status" className="payment-state">
              <span /> Waiting for payment verification
            </p>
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
      <Link className="text-link" href="/contact">
        Payment help
      </Link>
      <p className="checkout-foot">
        <ShieldCheck size={16} />{" "}
        {details.mode === "gateway"
          ? "Your invoice and ticket unlock after FamGateway verifies the transfer."
          : "Escape confirms your booking after checking the received transfer."}
      </p>
    </section>
  );
}
