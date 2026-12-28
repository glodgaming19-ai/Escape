"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

const messages: Record<string, string> = {
  session:
    "Owner session expired or access denied. Sign in again to check status.",
  origin:
    "Request origin rejected. Use https://www.glodcore.in in the same browser.",
  auth: "Could not verify the Owner session. No gateway request was sent.",
  consent: "The server could not confirm your approval.",
  locked:
    "Creation is locked. Refresh to review the current deployment checks.",
  claimed: "An attempt already exists. Check that order in FamGateway.",
  storage:
    "The database could not confirm the single-use lock. No gateway request was sent by this submission.",
  expired:
    "The window closed after the database lock. No gateway request was sent. Keep the record.",
  save: "Could not save the gateway response. There may already be an order.",
  validation:
    "FamGateway returned an order ID, but checkout validation failed.",
  provider: "FamGateway order creation could not be confirmed.",
  unknown: "The server response could not be confirmed. An order may exist.",
};

export function CreateOrder() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [approved, setApproved] = useState(false);
  const [state, setState] = useState("idle");
  const started = useRef(false);
  useEffect(() => setReady(true), []);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!approved || started.current) return;
    started.current = true;
    setState("pending");
    try {
      const response = await fetch("/api/admin/gateway-check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ approve: "one-rupee" }),
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(50000),
      });
      const { code } = await response.json();
      if (response.status === 201 && code === "created") {
        setState("created");
        router.refresh();
      } else {
        setState(
          typeof code === "string" && Object.hasOwn(messages, code)
            ? code
            : "unknown",
        );
      }
    } catch {
      setState("unknown");
    }
  }
  return (
    <form onSubmit={submit} className="stack" method="post">
      <label>
        <input
          type="checkbox"
          required
          disabled={!ready || state !== "idle"}
          checked={approved}
          onChange={(e) => setApproved(e.target.checked)}
        />{" "}
        I have approval for one ₹1 payment from an authorised independent payer.
      </label>
      <button
        type="submit"
        disabled={!ready || !approved || state !== "idle"}
        className="btn"
      >
        {!ready
          ? "Loading controls…"
          : state === "idle"
            ? "Create one live ₹1 order"
            : state === "pending"
              ? "Creating order…"
              : state === "created"
                ? "Order created"
                : "Creation stopped"}
      </button>
      <div role="status" aria-live="polite">
        {state === "pending" &&
          "Creating one ₹1 order. Please wait and do not submit again."}
        {state === "created" && "Order created and saved. Loading checkout…"}
      </div>
      {messages[state] && (
        <p role="alert">
          {messages[state]} Check FamGateway before continuing. Do not submit
          again.
        </p>
      )}
      {state !== "idle" && state !== "pending" && (
        <a href="/admin/gateway-check">Refresh status only</a>
      )}
      {state === "session" && <a href="/admin/login">Sign back in</a>}
    </form>
  );
}
