"use client";

import { useState } from "react";
import type { OrderTiming } from "../lib/famgateway-protocol";

type CheckoutAttempt = {
  id: string;
  purpose: "booking" | "extension";
  state: string;
  stage: string;
  failed_validation: string | null;
  error_code: string | null;
  provider_http_status: number | null;
  provider_response_status: string | null;
  provider_order_id: string | null;
  created_at: string;
  failed_at: string | null;
  checked_at: string | null;
  order_timing: OrderTiming | null;
};

type CheckoutDiagnostics = {
  available: boolean;
  latest: CheckoutAttempt | null;
  open: CheckoutAttempt[];
};

export type PaymentGatewaySettings = {
  apiKeyPresent: boolean;
  receivingIdPresent: boolean;
  receivingIdValid: boolean;
  siteUrlValid: boolean;
  callbackUrl: string | null;
  configured: boolean;
  liveEnabled: boolean;
  checkout: CheckoutDiagnostics;
};

type Check = PaymentGatewaySettings & {
  reachable: boolean;
  credentials: "unchecked" | "accepted" | "rejected" | "inconclusive";
  checkedAt: string;
};

export function PaymentGatewayStatus({
  settings,
}: {
  settings: PaymentGatewaySettings;
}) {
  const [check, setCheck] = useState<Check>();
  const [checking, setChecking] = useState(false);
  const [checkingOrder, setCheckingOrder] = useState("");
  const [diagnostics, setDiagnostics] = useState<CheckoutDiagnostics>();
  const [error, setError] = useState("");
  const config = check ?? settings;
  const checkout = diagnostics ?? config.checkout;
  const timing = checkout.latest?.order_timing;
  const readiness = !config.configured
    ? "Setup incomplete"
    : !config.liveEnabled
      ? "Live payments disabled"
      : !check
        ? "Check required"
        : !check.reachable
          ? "Provider unreachable"
          : check.credentials === "accepted"
            ? "Ready for checkout — authenticated lookup passed"
            : check.credentials === "rejected"
              ? "Provider rejected credentials or account"
              : "Merchant verification pending";

  async function diagnose() {
    setChecking(true);
    setError("");
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check payment gateway" }),
      });
      const data = await response.json();
      if (!response.ok)
        throw Error(data.error || "Unable to check FamGateway.");
      setCheck(data);
      setDiagnostics(data.checkout);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setChecking(false);
    }
  }

  async function checkUnlinkedOrder(order: string) {
    setCheckingOrder(order);
    setError("");
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check unlinked gateway order", order }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || "Unable to verify order.");
      setDiagnostics(data.checkout);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setCheckingOrder("");
    }
  }

  return (
    <section className="panel">
      <h2>FamGateway payment status</h2>
      <dl className="summary">
        <dt>Gateway configuration</dt>
        <dd>{config.configured ? "Configured" : "Incomplete"}</dd>
        <dt>API key</dt>
        <dd>{config.apiKeyPresent ? "Detected" : "Missing"}</dd>
        <dt>Receiving UPI ID</dt>
        <dd>
          {config.receivingIdValid
            ? "Detected"
            : config.receivingIdPresent
              ? "Invalid format"
              : "Missing"}
        </dd>
        <dt>Canonical HTTPS site</dt>
        <dd>{config.siteUrlValid ? "Valid" : "Missing or invalid SITE_URL"}</dd>
        <dt>Live payments switch</dt>
        <dd>{config.liveEnabled ? "Enabled" : "Disabled"}</dd>
        <dt>Provider reachability</dt>
        <dd>
          {check
            ? check.reachable
              ? "Reachable"
              : "Not reachable during check"
            : "Not checked"}
        </dd>
        <dt>Merchant credential check</dt>
        <dd>
          {!check || check.credentials === "unchecked"
            ? "Not verified"
            : check.credentials === "accepted"
              ? "Accepted for existing-order lookup"
              : check.credentials === "rejected"
                ? "Provider rejected key or account"
                : "Inconclusive"}
        </dd>
        <dt>Payment readiness</dt>
        <dd>{readiness}</dd>
        {config.callbackUrl && (
          <>
            <dt>Webhook URL</dt>
            <dd>
              <code style={{ overflowWrap: "anywhere" }}>
                {config.callbackUrl}
              </code>
            </dd>
          </>
        )}
      </dl>
      <p>
        The check uses the provider status page and, when one exists, reads an
        existing order. It does not create an order or move money.
      </p>
      {check?.credentials === "unchecked" && (
        <p>No existing order was available for credential verification.</p>
      )}
      {check?.credentials === "inconclusive" && (
        <p>The check could not confirm merchant credentials.</p>
      )}
      <button
        type="button"
        className="button secondary"
        disabled={checking}
        onClick={() => void diagnose()}
      >
        {checking ? "Checking…" : "Check Gateway Now"}
      </button>
      <h3>Checkout diagnostics</h3>
      {!checkout.available ? (
        <p>
          Checkout diagnostics are unavailable. Check the Supabase migration and
          Vercel server logs.
        </p>
      ) : checkout.latest ? (
        <dl className="summary">
          <dt>Latest checkout error</dt>
          <dd>{checkout.latest.error_code?.replaceAll("_", " ")}</dd>
          <dt>Attempt</dt>
          <dd>
            {checkout.latest.purpose} · {checkout.latest.id}
          </dd>
          <dt>Stage</dt>
          <dd>{checkout.latest.stage}</dd>
          <dt>Provider HTTP status</dt>
          <dd>
            {checkout.latest.provider_http_status ?? "No HTTP status recorded"}
          </dd>
          <dt>Provider response status</dt>
          <dd>
            {checkout.latest.provider_response_status ??
              "No response status recorded"}
          </dd>
          <dt>Failed validation</dt>
          <dd>{checkout.latest.failed_validation ?? "None recorded"}</dd>
          {timing && (
            <>
              <dt>Provider creation (IST)</dt>
              <dd>{timing.providerCreatedIst ?? "Missing or invalid"}</dd>
              <dt>Provider expiration (IST)</dt>
              <dd>{timing.providerExpiresIst ?? "Missing or invalid"}</dd>
              <dt>Parsed expiration (UTC)</dt>
              <dd>{timing.expiresUtc ?? "Unavailable"}</dd>
              {timing.checkoutExpiresUtc !== timing.expiresUtc && (
                <>
                  <dt>Checkout cutoff (UTC)</dt>
                  <dd>{timing.checkoutExpiresUtc ?? "Unavailable"}</dd>
                </>
              )}
              <dt>Server validation time (UTC)</dt>
              <dd>{timing.serverUtc}</dd>
              <dt>Remaining seconds at validation</dt>
              <dd>{timing.remainingSeconds ?? "Unavailable"}</dd>
              <dt>Provider-declared lifetime (seconds)</dt>
              <dd>{timing.lifetimeSeconds ?? "Unavailable"}</dd>
              <dt>Expiration check</dt>
              <dd>{timing.rejection ?? "Accepted"}</dd>
            </>
          )}
          <dt>Recorded</dt>
          <dd>{new Date(checkout.latest.failed_at!).toLocaleString()}</dd>
        </dl>
      ) : (
        <p>No checkout errors recorded.</p>
      )}
      {!!checkout.open.length && (
        <>
          <h4>Unlinked FamGateway orders</h4>
          <ul>
            {checkout.open.map((row) => (
              <li key={row.id}>
                {row.provider_order_id ?? "Provider order ID unavailable"} ·{" "}
                {new Date(row.created_at).toLocaleString()}
                {row.state === "review" ? (
                  <p>
                    Payment verified. Review the payment in FamGateway before
                    taking action. Escape has issued no booking or ticket for
                    this order.
                  </p>
                ) : row.state === "orphan" && row.provider_order_id ? (
                  <button
                    type="button"
                    className="button secondary"
                    disabled={!!checkingOrder || checking}
                    onClick={() =>
                      void checkUnlinkedOrder(row.provider_order_id!)
                    }
                  >
                    {checkingOrder === row.provider_order_id
                      ? "Checking…"
                      : "Check order"}
                  </button>
                ) : (
                  <p>
                    Check the FamGateway Transactions dashboard for this
                    attempt. Pending orders expire automatically.
                  </p>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
