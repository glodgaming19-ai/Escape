"use client";
import { useState } from "react";
import { addOns } from "../lib/customer-details";
import { duration } from "../lib/content";
import { send } from "./booking";

const durations = Array.from({ length: 48 }, (_, i) => (i + 1) * 15);

export function CustomBooking({ online }: { online: boolean }) {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  if (!online)
    return (
      <div className="panel booking-panel">
        <h2>Custom requests are offline</h2>
        <p>
          Online requests will be available when the booking database is
          connected.
        </p>
      </div>
    );
  return (
    <form
      className="panel booking-panel custom-builder"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const f = new FormData(form);
        setBusy(true);
        setError("");
        setNotice("");
        try {
          await send({
            action: "custom",
            platform: f.get("platform"),
            game: f.get("game"),
            minutes: Number(f.get("minutes")),
            addons: f.getAll("addons"),
            preferred: f.get("preferred") || undefined,
            name: f.get("name"),
            email: f.get("email"),
            phone: f.get("phone"),
            notes: f.get("notes"),
            website: f.get("website"),
          });
          form.reset();
          setNotice(
            "Request sent. Escape will confirm availability and send you a quote separately.",
          );
        } catch (error) {
          setError((error as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>Build a custom session</h2>
      <p>
        Tell us what you want to play, for how long, and what extras you need.
        The arena checks availability before quoting.
      </p>
      <div className="custom-grid">
        <label>
          Platform
          <select name="platform" defaultValue="ps5">
            <option value="ps5">PlayStation 5</option>
            <option value="pc">Gaming PC</option>
          </select>
        </label>
        <label>
          Session length
          <select name="minutes" defaultValue="60">
            {durations.map((m) => (
              <option key={m} value={m}>
                {duration(m)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Game
          <input
            name="game"
            required
            maxLength={100}
            placeholder="Enter the game you want to play"
          />
        </label>
        <label>
          Preferred date (optional)
          <input name="preferred" type="date" />
        </label>
      </div>
      <fieldset>
        <legend>Add-ons</legend>
        <div className="addon-options">
          {addOns.map((addon) => (
            <label className="check" key={addon}>
              <input type="checkbox" name="addons" value={addon} />
              {addon}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="custom-grid">
        <label>
          Full name
          <input
            name="name"
            autoComplete="name"
            required
            minLength={2}
            maxLength={100}
          />
        </label>
        <label>
          Mobile number
          <input
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            required
            maxLength={25}
          />
        </label>
        <label>
          Email address
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
          />
        </label>
        <label>
          Anything else? (optional)
          <textarea name="notes" maxLength={1500} />
        </label>
      </div>
      <input
        className="trap"
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
      />
      <button className="button" disabled={busy}>
        {busy ? "Sending…" : "Request a Quote"}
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
