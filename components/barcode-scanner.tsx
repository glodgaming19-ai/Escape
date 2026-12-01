"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, QrCode } from "lucide-react";
import { StatusPill } from "./status-pill";
import { duration, ist } from "../lib/content";

const states: Record<string, string> = {
  valid: "Valid ticket. Ready to activate.",
  activated: "Ticket redeemed. Session started.",
  redeemed: "This ticket was already redeemed.",
  expired: "Ticket or scheduled booking has expired.",
  invalid: "Ticket not found.",
  unpaid: "The booking payment is unverified.",
  cancelled: "This booking was cancelled or refunded.",
  wrong_time: "This booking is outside its scheduled time.",
  outside_window: "This booking is outside its scheduled time.",
  resource_unavailable:
    "The shared display is unavailable for the full session.",
};
const reasons = {
  too_early: "The scheduled start time has not arrived.",
  too_late: "The scheduled session has ended.",
  ticket_expired: "The ticket validity period has ended.",
};
type TicketResult = {
  state: string;
  reason?: keyof typeof reasons;
  reference?: string;
  name?: string;
  plan?: string;
  platform?: string;
  minutes?: number;
  starts_at?: string;
  ends_at?: string;
};
export function BarcodeScanner({ activate }: { activate: () => void }) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<TicketResult>();
  const [active, setActive] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [lastScan, setLastScan] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const controls = useRef<{ stop: () => void } | null>(null);
  useEffect(
    () => () => {
      controls.current?.stop();
    },
    [],
  );
  async function check(
    input: string,
    redeem: boolean,
    override?: keyof typeof reasons,
  ) {
    setBusy(true);
    setError("");
    setResult(undefined);
    setLastScan(input);
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ticket",
          code: input,
          redeem,
          override,
        }),
      });
      const next = await response.json();
      if (!response.ok) throw Error(next.error);
      setResult(next);
      if (next.state === "activated") activate();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function startCamera() {
    setError("");
    setActive(true);
    try {
      const { BrowserMultiFormatReader } = await import("@zxing/browser");
      let read = false;
      controls.current =
        await new BrowserMultiFormatReader().decodeFromConstraints(
          {
            video: { facingMode: { ideal: "environment" } },
            audio: false,
          },
          video.current ?? undefined,
          (result, _error, scanner) => {
            if (!result || read) return;
            read = true;
            scanner.stop();
            setActive(false);
            setCode(result.getText());
            void check(result.getText(), automatic);
          },
        );
    } catch {
      setActive(false);
      setError(
        "Camera could not start. Allow camera access in your browser or enter the booking code.",
      );
    }
  }
  return (
    <section className="panel scanner-panel">
      <span className="eyebrow">
        <QrCode size={15} /> FRONT DESK
      </span>
      <h2>Scan a gaming ticket</h2>
      <p>
        Scan the customer’s barcode or QR, or enter their booking reference. USB
        scanners can type directly into the reference field.
      </p>
      <video
        ref={video}
        className="scanner-video"
        hidden={!active}
        muted
        playsInline
      />
      <div className="actions">
        <button
          className="button secondary"
          disabled={busy}
          onClick={() =>
            active
              ? (controls.current?.stop(), setActive(false))
              : void startCamera()
          }
        >
          <Camera size={17} /> {active ? "Stop Camera" : "Start Camera"}
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void check(code, automatic);
        }}
      >
        <label>
          Ticket or booking reference
          <input
            autoComplete="off"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Scan or enter booking reference"
            required
            maxLength={80}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={automatic}
            onChange={(e) => setAutomatic(e.target.checked)}
          />
          Automatically activate a valid scan
        </label>
        <button className="button" disabled={busy}>
          Validate Ticket
        </button>
      </form>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {result && (
        <article
          className={
            "scan-result " +
            (["valid", "activated"].includes(result.state) ? "valid" : "")
          }
        >
          <StatusPill value={result.state} />
          <p role="status">
            {states[result.state] ?? "Unable to check the ticket."}
          </p>
          {result.reason && <p>{reasons[result.reason]}</p>}
          {result.reference && (
            <p>
              {result.reference} · {result.name} · {result.plan} ·{" "}
              {duration(result.minutes ?? 0)}
            </p>
          )}
          {result.starts_at && (
            <p>
              {ist(result.starts_at)} – {ist(result.ends_at!)} IST
            </p>
          )}
          {result.state === "outside_window" && result.reason && (
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    "This booking is outside its scheduled time. Are you sure you want to continue?",
                  )
                ) {
                  void check(lastScan, true, result.reason);
                }
              }}
            >
              Override and Start Session
            </button>
          )}
          {result.state === "valid" && (
            <button
              className="button"
              disabled={busy}
              onClick={() => void check(lastScan, true)}
            >
              Redeem and Start Session
            </button>
          )}
        </article>
      )}
    </section>
  );
}
