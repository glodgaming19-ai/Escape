"use client";

import { Monitor, RefreshCw, Send, Settings, Smartphone } from "lucide-react";
import {
  emailPreview,
  emailPreviews,
  type EmailPreview,
} from "../lib/email-preview";
import { useEffect, useState } from "react";
import { ist } from "../lib/content";

type Channel = "email" | "whatsapp";
type Configuration = {
  presence: Record<string, boolean>;
  signingReady: boolean;
  language: string;
  email: boolean;
  whatsapp: boolean;
};
type Operation = {
  scope: string;
  operation_id: string;
  happened_at: string;
  stage: string;
  detail: string;
  code: string | null;
};
type Result = { status: string; providerStatus?: number; operationId?: string };
const emailKeys = [
  "TICKET_DELIVERY_SIGNING_KEY",
  "TICKET_EMAIL_FROM",
  "RESEND_API_KEY",
];
const whatsappKeys = [
  "WHATSAPP_ACCESS_TOKEN",
  "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_TICKET_TEMPLATE",
  "WHATSAPP_TICKET_LANGUAGE",
];

export function DeliverySettings() {
  const [data, setData] = useState<{
    delivery: Configuration;
    operations: Operation[];
    available: boolean;
  }>();
  const [error, setError] = useState("");
  const [results, setResults] = useState<Partial<Record<Channel, Result>>>({});
  const [busy, setBusy] = useState(false);
  const [template, setTemplate] = useState<EmailPreview>("confirmation");
  const [mobile, setMobile] = useState(false);
  const [plain, setPlain] = useState(false);
  const preview = emailPreview(template);
  async function load() {
    try {
      const response = await fetch("/api/admin?operations", {
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      setData(await response.json());
    } catch {
      setError("Could not read delivery settings.");
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function check(channel: Channel, recipient?: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: recipient ? "delivery test" : "delivery check",
          channel,
          recipient,
          confirmed: Boolean(recipient),
        }),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error);
      setResults((previous) => ({ ...previous, [channel]: result }));
      await load();
    } catch (e) {
      setError((e as Error).message || "Could not run the provider check.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel stack">
      <h2>Customer Notification and Delivery</h2>
      <section className="panel stack delivery-email-preview">
        <div>
          <h3>Transactional email preview</h3>
          <p>Sample data only. Opening a preview does not send an email.</p>
        </div>
        <div className="actions">
          <label>
            Template{" "}
            <select
              value={template}
              onChange={(event) =>
                setTemplate(event.target.value as EmailPreview)
              }
            >
              {Object.entries(emailPreviews).map(([id, title]) => (
                <option value={id} key={id}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button secondary"
            aria-pressed={!mobile && !plain}
            onClick={() => {
              setPlain(false);
              setMobile(false);
            }}
          >
            <Monitor size={17} /> Desktop
          </button>
          <button
            type="button"
            className="button secondary"
            aria-pressed={mobile && !plain}
            onClick={() => {
              setPlain(false);
              setMobile(true);
            }}
          >
            <Smartphone size={17} /> Mobile
          </button>
          <button
            type="button"
            className="button outline"
            aria-pressed={plain}
            onClick={() => setPlain(true)}
          >
            Plain text
          </button>
        </div>
        <p>
          <strong>Subject</strong> {preview.subject}
        </p>
        {plain ? (
          <pre className="email-plain-preview">{preview.text}</pre>
        ) : (
          <iframe
            className={"email-preview-frame" + (mobile ? " mobile" : "")}
            title={emailPreviews[template] + " sample"}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={preview.html
              .replace("<head>", '<head><base target="_blank">')
              .replace(
                "https://escape.glodcore.in/escape-ticket-logo.png",
                "/escape-ticket-logo.png",
              )}
          />
        )}
      </section>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Loading delivery settings…</p>}
      {data && (
        <>
          <p>
            Secure tracking links{" "}
            {data.delivery.signingReady
              ? "ready"
              : "require a signing key and canonical HTTPS site"}
            .
          </p>
          <div className="custom-grid">
            {(["email", "whatsapp"] as const).map((channel) => {
              const name = channel === "email" ? "Email" : "WhatsApp";
              const config = results[channel];
              return (
                <section key={channel} className="panel stack">
                  <h3>{name}</h3>
                  <strong>
                    {data.delivery[channel] ? "Configured" : "Not Configured"}
                  </strong>
                  <ul>
                    {(channel === "email" ? emailKeys : whatsappKeys).map(
                      (key) => (
                        <li key={key}>
                          {key} ·{" "}
                          {data.delivery.presence[key] ? "Detected" : "Missing"}
                        </li>
                      ),
                    )}
                  </ul>
                  {channel === "whatsapp" && (
                    <p>Template language {data.delivery.language}</p>
                  )}
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() => void check(channel)}
                  >
                    <Settings size={17} /> Check {name} Configuration
                  </button>
                  {config && (
                    <p role="status">
                      {config.status}
                      {config.providerStatus &&
                        " · HTTP " + config.providerStatus}
                      {config.operationId &&
                        " · Operation ID " + config.operationId}
                    </p>
                  )}
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      const fields = new FormData(event.currentTarget);
                      const recipient = String(
                        fields.get("recipient") ?? "",
                      ).trim();
                      if (recipient && fields.get("confirmed") === "on")
                        void check(channel, recipient);
                    }}
                  >
                    <label>
                      Authorized test recipient
                      <input
                        name="recipient"
                        required
                        disabled={!data.delivery[channel]}
                        type={channel === "email" ? "email" : "tel"}
                      />
                    </label>
                    <label className="check">
                      <input
                        type="checkbox"
                        name="confirmed"
                        required
                        disabled={!data.delivery[channel]}
                      />
                      I confirm this recipient has consented and the test may
                      incur a provider charge.
                    </label>
                    <button
                      className="button"
                      disabled={busy || !data.delivery[channel]}
                    >
                      <Send size={17} /> Send Test {name}
                      {channel === "whatsapp" ? " Message" : ""}
                    </button>
                  </form>
                </section>
              );
            })}
          </div>
          <section className="stack">
            <div className="actions">
              <h3>Latest failures</h3>
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => void load()}
              >
                <RefreshCw size={17} /> Refresh Diagnostics
              </button>
            </div>
            {!data.available && (
              <p>
                Database diagnostics unavailable. Check whether Migration 14 is
                applied.
              </p>
            )}
            {data.available && !data.operations.length && (
              <p>No failures recorded.</p>
            )}
            {data.operations.map((operation) => (
              <article className="record-row" key={operation.scope}>
                <strong>
                  {{
                    manual: "Manual booking",
                    scanner: "Ticket image decoding",
                    delivery: "Notification delivery",
                  }[operation.scope] ?? operation.scope}
                </strong>
                <span>
                  {operation.stage} · {operation.detail}
                  {operation.code && " · Code " + operation.code}
                </span>
                <small>
                  {ist(operation.happened_at)} IST · Operation ID{" "}
                  {operation.operation_id}
                </small>
              </article>
            ))}
          </section>
        </>
      )}
    </section>
  );
}
