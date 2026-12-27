"use client";
import { useEffect, useState } from "react";
import { api, money } from "./catalog";
import { claimPaymentSilence } from "../components/arena-audio";
import { useTime } from "./shop";

type Session = {
  state: string;
  deadline?: number;
  intent?: string;
  checkout?: string;
  amount: number;
  serverTime: number;
};
export function Upi({
  id,
  token,
  initial,
  onChange,
}: {
  id: string;
  token: string;
  initial: Session;
  onChange: () => void;
}) {
  const [session, set] = useState(initial),
    [qr, image] = useState(""),
    [offset, sync] = useState(0),
    [error, show] = useState(""),
    [retry, attempt] = useState(0),
    now = useTime();
  const remaining = Math.max(
    0,
    Math.ceil(((session.deadline || 0) - now - offset) / 1000),
  );
  const active = session.state === "pending" && remaining > 0 && !!now;
  useEffect(() => claimPaymentSilence(), []);
  useEffect(() => {
    let live = true,
      timer: number, failures = 0;
    async function poll() {
      try {
        const result: Session = await api("verifyPayment", {
          id,
          token,
          final: retry > 0,
        });
        if (!live) return;
        failures = 0;
        sync(result.serverTime - Date.now());
        set(result);
        show("");
        if (result.state === "expired") {
          try {
            const saved = JSON.parse(
              sessionStorage.getItem("escape-active") || "null",
            );
            if (saved?.id === id && saved.key?.startsWith("escape-request-"))
              sessionStorage.removeItem(saved.key);
          } catch {}
        }
        if (result.state !== initial.state) onChange();
        if (["creating", "pending"].includes(result.state))
          timer = window.setTimeout(poll, 6000);
      } catch (e) {
        if (!live) return;
        show((e as Error).message);
        if (++failures <= 4) timer = window.setTimeout(poll, 6000 * failures);
      }
    }
    poll();
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [id, token, retry, initial.state]);
  useEffect(() => {
    let live = true;
    const intent = session.intent;
    if (intent)
      import("qrcode")
        .then((q) => q.toDataURL(intent, { width: 300, margin: 4 }))
        .then((url) => {
          if (live) image(url);
        })
        .catch(() => {
          if (live) image("");
        });
    return () => {
      live = false;
    };
  }, [session.intent]);
  const expired =
    session.state === "expired" ||
    (session.state === "pending" && !!now && !remaining);
  return (
    <article className="panel stack upiBox">
      <div className="between">
        <span className="kicker">FamGateway · UPI</span>
        <strong>{money(initial.amount)}</strong>
      </div>
      {active && session.intent && !error ? (
        <>
          <h3>Pay securely with UPI</h3>
          <span>
            Expires in {Math.floor(remaining / 60)}:
            {String(remaining % 60).padStart(2, "0")}
          </span>
          {qr && (
            <img
              width={240}
              height={240}
              src={qr}
              alt="UPI payment QR for this rental"
            />
          )}
          <a className="btn" href={session.intent}>
            Pay with UPI app
          </a>
          <a className="btn ghost" href={session.checkout}>
            Open FamGateway checkout
          </a>
          <small>
            Check the recipient and exact total in your app. Pay once. This page
            checks for payment automatically.
          </small>
        </>
      ) : (
        <p>
          {expired
            ? "Session expired. If you paid, check the status before trying again."
            : session.state === "creating"
              ? "Preparing your secure checkout…"
              : session.state === "pending"
                ? "Checking payment status…"
                : session.state === "paid"
                  ? "Payment verified."
                  : "This payment needs review. Do not pay again. Contact Escape with your rental reference."}
        </p>
      )}
      {error && <span role="alert">{error}</span>}
      <button className="icon" onClick={() => attempt((n) => n + 1)}>
        Recheck payment
      </button>
      {expired && session.state === "expired" && (
        <a href="/rent">No payment sent? Choose dates again</a>
      )}
      <a href="/contact">Get payment help</a>
    </article>
  );
}
