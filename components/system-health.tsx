"use client";
import { useEffect, useState } from "react";
type Metrics = Record<string, number> & {
  largest: { name: string; bytes: number }[];
  storage: { bucket: string; files: number; bytes: number | null }[] | null;
};
type Report = {
  metrics: Metrics | null;
  responseMs: number;
  checkedAt: string;
  schedulerConfigured: boolean;
  gateway: { configured: boolean; liveEnabled: boolean };
  delivery: { email: boolean; whatsapp: boolean };
};
export function SystemHealth() {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState("Overview");
  async function refresh() {
    setError("");
    setLoading(true);
    try {
      const r = await fetch("/api/admin?health=1", { cache: "no-store" });
      if (!r.ok) throw Error();
      setReport(await r.json());
    } catch {
      setError("Health data is unavailable. Try again.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const m = report?.metrics;
  const bytes = (n: number) =>
    new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(
      n / 1048576,
    ) + " MiB";
  return (
    <section className="panel">
      <div className="actions">
        {[
          "Overview",
          "Database",
          "Storage",
          "API",
          "Payments",
          "Background tasks",
        ].map((label) => (
          <button
            key={label}
            className="button secondary"
            aria-pressed={view === label}
            onClick={() => setView(label)}
          >
            {label}
          </button>
        ))}
      </div>
      <p>
        {report &&
          "Checked " +
            new Date(report.checkedAt).toLocaleString() +
            " · Results cached for 45 seconds"}
      </p>
      <button
        className="button secondary"
        disabled={loading}
        onClick={() => void refresh()}
      >
        {loading ? "Checking…" : "Refresh"}
      </button>
      {error && <p role="alert">{error}</p>}
      {report && (
        <>
          {["Overview", "API", "Database"].includes(view) && (
            <p>
              Database: {m ? "Connected" : "Unavailable"} · Health RPC:{" "}
              {report.responseMs} ms
            </p>
          )}
          {view === "Database" && m && (
            <>
              <p>
                Database size: {bytes(m.database_bytes)} · Plan quota
                unavailable
              </p>
              <dl className="summary">
                {[
                  "tables",
                  "bookings",
                  "customers",
                  "payments",
                  "tickets",
                  "archived",
                  "sessions",
                  "audit_entries",
                ].map((k) => (
                  <div key={k}>
                    <dt>{k.replaceAll("_", " ")}</dt>
                    <dd>{m[k]}</dd>
                  </div>
                ))}
              </dl>
              <h3>Largest application tables</h3>
              {m.largest.map((t) => (
                <p key={t.name}>
                  {t.name} · {bytes(t.bytes)}
                </p>
              ))}
            </>
          )}
          {view === "Storage" && (
            <>
              <p>Storage plan quota unavailable.</p>
              {m?.storage?.length ? (
                m.storage.map((b) => (
                  <p key={b.bucket}>
                    {b.bucket} · {b.files} files ·{" "}
                    {b.bytes === null ? "size unavailable" : bytes(b.bytes)}
                  </p>
                ))
              ) : (
                <p>
                  {m?.storage
                    ? "No stored objects."
                    : "Storage metadata is unavailable."}
                </p>
              )}
            </>
          )}
          {view === "Payments" && (
            <p>
              FamGateway{" "}
              {report.gateway.configured ? "configured" : "not configured"} ·
              Live mode {report.gateway.liveEnabled ? "enabled" : "disabled"}.
              Use Settings for a provider check.
            </p>
          )}
          {view === "Background tasks" && (
            <p>
              Maintenance credential{" "}
              {report.schedulerConfigured ? "configured" : "missing"} · Email{" "}
              {report.delivery.email ? "configured" : "unconfigured"} · WhatsApp{" "}
              {report.delivery.whatsapp ? "configured" : "unconfigured"}.
              Scheduled job execution history is unavailable.
            </p>
          )}
        </>
      )}
    </section>
  );
}
