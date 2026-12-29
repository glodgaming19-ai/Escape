"use client";

import { useEffect, useState } from "react";
import { Activity, Database, HardDrive, Radar, RefreshCw } from "lucide-react";
import { Counter } from "./admin-overview";
import { StatusPill } from "./status-pill";
import { ist } from "../lib/content";

type Metrics = Record<string, number> & {
  largest: { name: string; bytes: number }[];
  storage: { bucket: string; files: number; bytes: number | null }[] | null;
};
type Monitoring = {
  activeReservations: number;
  unlinked: number;
  gateway: {
    pending: number;
    expired: number;
    review: number;
    lastVerified: string | null;
    lastWebhookVerification: string | null;
  };
  delivery: {
    pending: number;
    accepted: number;
    failed: number;
    emailRetry: number;
  };
  operations: {
    scope: string;
    operation_id: string;
    stage: string;
    detail: string;
    code: string | null;
    happened_at: string;
  }[];
  checkoutFailures: {
    id: string;
    stage: string;
    failed_validation: string | null;
    error_code: string | null;
    provider_http_status: number | null;
    failed_at: string;
  }[];
  maintenance: {
    outcome: string;
    finished_at: string;
    duration_ms: number;
    stage: string;
    reconciled: number | null;
  }[];
};
type Report = {
  metrics: Metrics | null;
  monitoring: Monitoring | null;
  responseMs: number;
  checkedAt: string;
  lastSuccessfulCheck: string | null;
  version: string | null;
  schedulerConfigured: boolean;
  gateway: {
    configured: boolean;
    liveEnabled: boolean;
    reachable: boolean | null;
  };
  delivery: { email: boolean; whatsapp: boolean };
};
const groups = [
  "Overview",
  "Database",
  "Storage",
  "Payments",
  "Notifications",
  "Background tasks",
  "Diagnostics",
] as const;
const formatter = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
function bytes(n: number) {
  return n >= 1073741824
    ? formatter.format(n / 1073741824) + " GiB"
    : formatter.format(n / 1048576) + " MiB";
}
const amount = (n?: number) =>
  n == null ? "Unavailable" : formatter.format(n);
const stamp = (v?: string | null) =>
  v ? ist(v) + " IST" : "No evidence recorded";
function MetricsGrid({ items }: { items: [string, string | number][] }) {
  return (
    <dl className="health-metrics">
      {items.map(([label, value]) => {
        const count =
          typeof value === "number"
            ? value
            : /^\d[\d,]*$/.test(value)
              ? Number(value.replaceAll(",", ""))
              : null;
        return (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{count === null ? value : <Counter value={count} />}</dd>
          </div>
        );
      })}
    </dl>
  );
}
function Bars({
  values,
}: {
  values: { label: string; value: number; detail?: string }[];
}) {
  const max = Math.max(...values.map((d) => d.value), 1);
  return (
    <ul className="health-bars">
      {values.map((row) => (
        <li key={row.label}>
          <span>{row.label}</span>
          <strong>{bytes(row.value)}</strong>
          <div
            aria-hidden="true"
            style={
              { "--fill": (row.value / max) * 100 + "%" } as React.CSSProperties
            }
          >
            <i />
          </div>
          {row.detail && <small>{row.detail}</small>}
        </li>
      ))}
    </ul>
  );
}
export function SystemHealth() {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<(typeof groups)[number]>("Overview");
  async function refresh(signal?: AbortSignal) {
    setError("");
    setLoading(true);
    try {
      const response = await fetch("/api/admin?health=1", {
        cache: "no-store",
        signal,
      });
      if (!response.ok) throw Error();
      setReport(await response.json());
    } catch {
      if (!signal?.aborted)
        setError("Health data is unavailable. Refresh to try again.");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }
  useEffect(() => {
    const c = new AbortController();
    void refresh(c.signal);
    return () => c.abort();
  }, []);
  const db = report?.metrics;
  const monitor = report?.monitoring;
  const storage = db?.storage;
  const sizes = storage?.filter((b) => b.bytes !== null) ?? [];
  const storageTotal =
    storage && sizes.length === storage.length
      ? sizes.reduce((n, b) => n + b.bytes!, 0)
      : null;
  const ops = monitor?.operations ?? [];
  return (
    <section className="health-dashboard">
      <header className="health-header panel" data-motion="workspace">
        <div className="health-radar">
          <Radar size={37} />
        </div>
        <div>
          <h2>Infrastructure & diagnostics</h2>
          <p>
            {report
              ? "Checked " + stamp(report.checkedAt) + " · 45-second cache"
              : "Checking application services"}
          </p>
        </div>
        <button
          className="button secondary"
          disabled={loading}
          onClick={() => void refresh()}
        >
          <RefreshCw size={16} />
          {loading ? "Checking…" : "Refresh"}
        </button>
      </header>
      <nav className="health-tabs" aria-label="System Health sections">
        {groups.map((group) => (
          <button
            key={group}
            type="button"
            className="button secondary"
            aria-pressed={view === group}
            onClick={() => setView(group)}
          >
            {group}
          </button>
        ))}
      </nav>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!report && loading && (
        <div
          className="ops-skeleton"
          role="status"
          aria-label="Loading infrastructure data"
        >
          <i />
          <i />
          <i />
        </div>
      )}
      {report && view === "Overview" && (
        <>
          <div className="health-overview" data-motion="workspace">
            <article className="panel">
              <Activity size={21} />
              <small>Application</small>
              <strong>Responding</strong>
              <span>Version {report.version ?? "unavailable"}</span>
            </article>
            <article className="panel">
              <Database size={21} />
              <small>Database connection</small>
              <strong>{db ? "Connected" : "Unavailable"}</strong>
              <span>
                Health query {db ? report.responseMs + " ms" : "unavailable"}
              </span>
            </article>
            <article className="panel">
              <HardDrive size={21} />
              <small>Database size</small>
              <strong>{db ? bytes(db.database_bytes) : "Unavailable"}</strong>
              <span>Quota unavailable</span>
            </article>
          </div>
          <div className="health-columns">
            <article className="panel">
              <h3>Service configuration</h3>
              <MetricsGrid
                items={[
                  [
                    "FamGateway",
                    report.gateway.configured ? "Configured" : "Not configured",
                  ],
                  [
                    "Email",
                    report.delivery.email ? "Configured" : "Not configured",
                  ],
                  [
                    "WhatsApp",
                    report.delivery.whatsapp ? "Configured" : "Not configured",
                  ],
                  [
                    "Maintenance",
                    report.schedulerConfigured
                      ? "Configured"
                      : "Not configured",
                  ],
                ]}
              />
            </article>
            <article className="panel">
              <h3>Latest operational evidence</h3>
              <p>
                Last successful system check:{" "}
                {stamp(report.lastSuccessfulCheck)}
              </p>
              <p>
                Last successful maintenance:{" "}
                {stamp(
                  monitor?.maintenance.find((x) => x.outcome === "success")
                    ?.finished_at,
                )}
              </p>
              <p>
                Last verified payment: {stamp(monitor?.gateway.lastVerified)}
              </p>
              <StatusPill
                value={!monitor ? "limited data" : "data connected"}
              />
            </article>
          </div>
        </>
      )}
      {report && view === "Database" && (
        <article className="panel">
          <h3>PostgreSQL database</h3>
          <p>
            {db ? bytes(db.database_bytes) : "Size unavailable"} · Quota
            unavailable
          </p>
          <MetricsGrid
            items={[
              ["Application tables", amount(db?.tables)],
              ["Bookings", amount(db?.bookings)],
              ["Payments", amount(db?.payments)],
              ["Customers", amount(db?.customers)],
              ["Tickets", amount(db?.tickets)],
              ["Active reservations", amount(monitor?.activeReservations)],
              ["Archived bookings", amount(db?.archived)],
              ["Audit events", amount(db?.audit_entries)],
            ]}
          />
          <h4>Largest tables</h4>
          {db?.largest?.length ? (
            <Bars
              values={db.largest.map((t) => ({
                label: t.name,
                value: t.bytes,
              }))}
            />
          ) : (
            <p>Table sizes unavailable.</p>
          )}
        </article>
      )}
      {report && view === "Storage" && (
        <article className="panel">
          <h3>Supabase object storage</h3>
          <p>
            {storageTotal !== null
              ? bytes(storageTotal) + " recorded"
              : "Recorded size unavailable"}{" "}
            · Quota unavailable
          </p>
          <p>
            {storage
              ? amount(storage.reduce((n, b) => n + b.files, 0)) +
                " objects with recorded bucket metadata"
              : "Object storage metadata unavailable"}
          </p>
          {sizes.length > 0 && (
            <Bars
              values={sizes.map((b) => ({
                label: b.bucket,
                value: b.bytes!,
                detail: amount(b.files) + " files",
              }))}
            />
          )}
          {storage
            ?.filter((b) => b.bytes === null)
            .map((b) => (
              <p key={b.bucket}>
                {b.bucket} · {amount(b.files)} files · Size unavailable
              </p>
            ))}
          {storage?.length === 0 && <p>No stored objects.</p>}
          <p>Utilization and warning thresholds require plan quota data.</p>
        </article>
      )}
      {report && view === "Payments" && (
        <article className="panel">
          <h3>FamGateway monitoring</h3>
          <MetricsGrid
            items={[
              [
                "Gateway",
                report.gateway.configured ? "Configured" : "Not configured",
              ],
              [
                "API status page",
                report.gateway.reachable === null
                  ? "Unchecked"
                  : report.gateway.reachable
                    ? "Reachable"
                    : "Probe failed",
              ],
              [
                "Live payments",
                report.gateway.liveEnabled ? "Enabled" : "Disabled",
              ],
              ["Pending orders", amount(monitor?.gateway.pending)],
              ["Expired orders", amount(monitor?.gateway.expired)],
              ["Reconciliation needed", amount(monitor?.gateway.review)],
              ["Unlinked orders", amount(monitor?.unlinked)],
            ]}
          />
          <p>
            Last verified webhook payment:{" "}
            {stamp(monitor?.gateway.lastWebhookVerification)}
          </p>
          <p>
            Last successful verification: {stamp(monitor?.gateway.lastVerified)}
          </p>
          <p>
            Latest checkout failure:{" "}
            {monitor?.checkoutFailures[0]?.stage ?? "No evidence recorded"} ·{" "}
            {stamp(monitor?.checkoutFailures[0]?.failed_at)}
          </p>
        </article>
      )}
      {report && view === "Notifications" && (
        <article className="panel">
          <h3>Notification queues</h3>
          <MetricsGrid
            items={[
              [
                "Email",
                report.delivery.email ? "Configured" : "Not configured",
              ],
              [
                "WhatsApp",
                report.delivery.whatsapp ? "Configured" : "Not configured",
              ],
              ["Pending", amount(monitor?.delivery.pending)],
              ["Accepted by provider", amount(monitor?.delivery.accepted)],
              ["Failed", amount(monitor?.delivery.failed)],
              [
                "Eligible email retries",
                report.delivery.email
                  ? amount(monitor?.delivery.emailRetry)
                  : "Email not configured",
              ],
            ]}
          />
          <p>Inbox or handset delivery confirmation is unavailable.</p>
          <p>
            Latest failure:{" "}
            {ops.find((o) => o.scope === "delivery")?.detail ??
              "No evidence recorded"}
          </p>
        </article>
      )}
      {report && view === "Background tasks" && (
        <article className="panel">
          <h3>Maintenance schedule</h3>
          <p>
            {report.schedulerConfigured
              ? "Maintenance credential configured"
              : "Maintenance credential missing"}
            .
          </p>
          {(["success", "failure"] as const).map((outcome) => {
            const run = monitor?.maintenance.find(
              (item) => item.outcome === outcome,
            );
            return (
              <p key={outcome}>
                <strong>
                  {outcome === "success"
                    ? "Last successful run"
                    : "Last failed run"}
                </strong>{" "}
                · {stamp(run?.finished_at)}
                {run && " · " + run.duration_ms + " ms · " + run.stage}
                {run?.reconciled != null &&
                  " · " + run.reconciled + " orders verified"}
              </p>
            );
          })}
          <p>
            Booking and extension cleanup, gateway reconciliation and delivery
            retries run through maintenance. Cleanup and retry totals per run
            are unavailable.
          </p>
        </article>
      )}
      {report && view === "Diagnostics" && (
        <article className="panel">
          <h3>Recent sanitized failures</h3>
          {!ops.length && !monitor?.checkoutFailures.length && (
            <p>
              {monitor
                ? "No failures recorded."
                : "Diagnostic data unavailable."}
            </p>
          )}
          {ops.map((o) => (
            <details className="health-diagnostic" key={o.operation_id}>
              <summary>
                {o.scope} · {o.stage} <small>{stamp(o.happened_at)}</small>
              </summary>
              <p>
                {o.detail}
                {o.code && " · Code " + o.code}
              </p>
              <code>{o.operation_id}</code>
              <p>
                {o.scope === "scanner"
                  ? "Try a full-size pass or the alternative QR."
                  : o.scope === "delivery"
                    ? "Check provider configuration and the booking’s delivery status."
                    : "Review the reservation and booking details before retrying."}
              </p>
            </details>
          ))}
          {monitor?.checkoutFailures.map((f) => (
            <details className="health-diagnostic" key={f.id}>
              <summary>
                Checkout · {f.stage} <small>{stamp(f.failed_at)}</small>
              </summary>
              <p>
                {[
                  f.failed_validation,
                  f.error_code,
                  f.provider_http_status && "HTTP " + f.provider_http_status,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <code>{f.id}</code>
              <p>
                Use this operation ID under Settings to review the order before
                retrying.
              </p>
            </details>
          ))}
        </article>
      )}
    </section>
  );
}
