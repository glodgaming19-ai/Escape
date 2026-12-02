"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, QrCode } from "lucide-react";
import { playArenaSound } from "../lib/arena-sound";
import { StatusPill } from "./status-pill";
import { duration, ist } from "../lib/content";
import type { ScannerDecoder, ScanRegion } from "./decode-ticket-image";

const states: Record<string, string> = {
  valid: "Valid ticket. Ready to activate.",
  rental_ticket:
    "Valid pickup ticket. Confirm physical handover from the rental booking record.",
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
  outside_schedule: "The arena schedule restricts this check-in.",
};
const restrictions: Record<string, string> = {
  outside_dates: "Today is outside the published operating dates.",
  outside_hours: "This session extends outside normal operating hours.",
  arena_closed: "The arena or platform is closed on the current schedule.",
};
type TicketResult = {
  restriction?: string;
  conflict?: string;
  proposed_start?: string;
  proposed_end?: string;

  state: string;
  reason?: keyof typeof reasons;
  reference?: string;
  name?: string;
  plan?: string;
  platform?: string;
  minutes?: number;
  starts_at?: string;
  ends_at?: string;
  checked_in_at?: string;
  session_end?: string;
};
export function BarcodeScanner({ activate }: { activate: () => void }) {
  const [code, setCode] = useState("");
  const [result, setResult] = useState<TicketResult>();
  const [active, setActive] = useState(false);
  const [automatic, setAutomatic] = useState(false);
  const [lastScan, setLastScan] = useState("");
  const [reason, setReason] = useState("");
  const overrideDialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const inputFile = useRef<HTMLInputElement>(null);
  useEffect(
    () => () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    },
    [imageUrl],
  );
  const [angle, setAngle] = useState(0);
  const [region, setRegion] = useState<ScanRegion>("whole");
  const [imageFormat, setImageFormat] = useState("unsupported");

  async function reportFailure(format: string, decoder: ScannerDecoder) {
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "scanner diagnostic", format, decoder }),
      });
      if (response.ok) return (await response.json()).operationId as string;
    } catch {}
    return "";
  }
  async function decodeImage(
    url: string,
    rotation: number,
    crop: ScanRegion,
    format: string,
  ) {
    setError("");
    setImageBusy(true);
    setResult(undefined);
    let decoder: ScannerDecoder = "image loader";
    try {
      const { decodeTicketImage } = await import("./decode-ticket-image");
      const result = await decodeTicketImage(url, rotation, crop);
      decoder = result.decoder;
      if (!("token" in result) || !result.token) throw Error();
      setCode(result.token);
      await check(result.token, false);
    } catch {
      const operation = await reportFailure(format, decoder);
      setError(
        (decoder === "image loader"
          ? "This image could not be opened. Export it as PNG, JPEG or WebP and retry."
          : "No Escape barcode or QR was readable. Try the original image, select its region, or enter the booking reference below.") +
          (operation ? " Operation ID " + operation : ""),
      );
    } finally {
      setImageBusy(false);
    }
  }
  function chooseImage(file?: File) {
    if (!file || busy || imageBusy) return;
    const format = file.type.replace("image/", "");
    if (!["png", "jpeg", "webp"].includes(format) || file.size > 10_000_000) {
      setError(
        "Choose a PNG, JPEG or WebP image smaller than 10 MB. Export PDFs and HEIC photos as PNG or JPEG.",
      );
      return;
    }
    const url = URL.createObjectURL(file);
    setAngle(0);
    setRegion("whole");
    setImageFormat(format);
    setImageUrl(url);
    setCode("");
    void decodeImage(url, 0, "whole", format);
  }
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
    overrideReason?: string,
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
          overrideReason,
        }),
      });
      const next = await response.json();
      if (!response.ok) throw Error(next.error);
      setResult(next);
      if (["valid", "activated"].includes(next.state))
        playArenaSound("success");
      else if (next.state !== "outside_window") playArenaSound("attention");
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
      <div className="scan-camera" hidden={!active}>
        <video ref={video} className="scanner-video" muted playsInline />
        <span className="scan-sweep" aria-hidden="true" />
      </div>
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
      <div
        className="panel ticket-image-input"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          chooseImage(event.dataTransfer.files[0]);
        }}
        onPaste={(event) => {
          const file = [...event.clipboardData.files].find((item) =>
            item.type.startsWith("image/"),
          );
          if (file) {
            event.preventDefault();
            chooseImage(file);
          }
        }}
      >
        <label>
          Upload barcode or QR image
          <input
            ref={inputFile}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => chooseImage(event.target.files?.[0])}
            disabled={imageBusy || busy}
          />
        </label>
        <p>
          Choose an image, drop one here, or paste a screenshot while the upload
          field is focused.
        </p>
        {imageUrl && (
          <img
            src={imageUrl}
            alt="Selected ticket image"
            className="scan-image-preview"
            style={{ rotate: angle + "deg" }}
          />
        )}
        {imageBusy && <p role="status">Reading ticket image…</p>}
        {imageUrl && (
          <div className="actions">
            <label>
              Crop to image region
              <select
                value={region}
                disabled={imageBusy || busy}
                onChange={(event) =>
                  setRegion(event.target.value as ScanRegion)
                }
              >
                <option value="whole">Whole image</option>
                <option value="top">Top</option>
                <option value="middle">Middle</option>
                <option value="bottom">Bottom</option>
              </select>
            </label>
            <button
              className="button secondary"
              disabled={imageBusy || busy}
              onClick={() => {
                const next = (angle + 90) % 360;
                setAngle(next);
                void decodeImage(imageUrl, next, region, imageFormat);
              }}
            >
              Rotate image
            </button>
            <button
              className="button secondary"
              disabled={imageBusy || busy}
              onClick={() =>
                void decodeImage(imageUrl, angle, region, imageFormat)
              }
            >
              Retry image
            </button>
            <button
              className="button secondary"
              disabled={imageBusy || busy}
              onClick={() => {
                setImageUrl("");
                setError("");
                setCode("");
                setResult(undefined);
                if (inputFile.current) inputFile.current.value = "";
              }}
            >
              Clear image
            </button>
          </div>
        )}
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
          {result.restriction && <p>{restrictions[result.restriction]}</p>}
          {result.conflict && (
            <p>
              Conflicting reservation: {result.conflict}. Resolve it in Booking
              Calendar before trying again.
            </p>
          )}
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
          {result.checked_in_at && (
            <p>
              Checked in {ist(result.checked_in_at)} IST
              {result.session_end &&
                " · Session ends " + ist(result.session_end) + " IST"}
            </p>
          )}
          {result.state === "outside_window" && result.reason && (
            <button
              className="button secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                setReason("");
                overrideDialog.current?.showModal();
              }}
            >
              Review time override
            </button>
          )}
          <dialog className="scanner-override" ref={overrideDialog}>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                overrideDialog.current?.close();
                void check(lastScan, true, result.reason, reason);
              }}
            >
              <h3>Check in outside the booking window?</h3>
              <p>
                {result.name} · {result.reference} ·{" "}
                {duration(result.minutes ?? 0)}
              </p>
              {result.restriction && <p>{restrictions[result.restriction]}</p>}
              {result.proposed_start && result.proposed_end && (
                <p>
                  Proposed session: {ist(result.proposed_start)} to{" "}
                  {ist(result.proposed_end)} IST.
                </p>
              )}
              <p>{result.reason && reasons[result.reason]}</p>
              {result.starts_at && result.ends_at && (
                <p>
                  Scheduled {ist(result.starts_at)} to {ist(result.ends_at)}{" "}
                  IST.
                  {(() => {
                    const difference =
                      result.reason === "too_early"
                        ? Date.parse(result.starts_at) - Date.now()
                        : Date.now() - Date.parse(result.ends_at);
                    return difference > 0
                      ? " About " +
                          Math.ceil(difference / 60000) +
                          (result.reason === "too_early"
                            ? " minutes early."
                            : " minutes late.")
                      : "";
                  })()}
                </p>
              )}
              <label>
                Reason for override
                <textarea
                  required
                  minLength={5}
                  maxLength={240}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
              <div className="actions">
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => overrideDialog.current?.close()}
                >
                  Keep schedule
                </button>
                <button className="button" disabled={reason.trim().length < 5}>
                  Confirm Override & Start Session
                </button>
              </div>
            </form>
          </dialog>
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
