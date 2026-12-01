"use client";

import { useState } from "react";

export type PaymentGatewaySettings = {
  apiKeyPresent: boolean;
  receivingIdPresent: boolean;
  receivingIdValid: boolean;
  siteUrlValid: boolean;
  callbackUrl: string | null;
  configured: boolean;
  liveEnabled: boolean;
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
  const [error, setError] = useState("");
  const config = check ?? settings;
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
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setChecking(false);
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
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
