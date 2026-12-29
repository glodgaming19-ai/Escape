"use client";
import { StatusPill } from "./status-pill";
import { useState } from "react";
import { money, type Plan } from "../lib/content";

export type Coupon = {
  id: string;
  kind: "fixed" | "percent";
  value: number;
  active: boolean;
  expires_at?: string | null;
  max_uses?: number | null;
  plan_id?: string | null;
  minimum: number;
  archived_at?: string | null;
  usage_count?: number;
  booking_count?: number;
};
type CouponAction =
  "activate" | "deactivate" | "archive" | "restore" | "delete";
const filters = ["All", "Active", "Inactive", "Expired", "Archived"] as const;
type Filter = (typeof filters)[number];
function state(coupon: Coupon): Exclude<Filter, "All"> {
  if (coupon.archived_at) return "Archived";
  if (coupon.expires_at && Date.parse(coupon.expires_at) <= Date.now())
    return "Expired";
  return coupon.active ? "Active" : "Inactive";
}
export function CouponManager({
  coupons,
  plans,
  busy,
  save,
  manage,
}: {
  coupons: Coupon[];
  plans: Plan[];
  busy: boolean;
  save: (values: Coupon) => Promise<unknown>;
  manage: (id: string, action: CouponAction) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState<Coupon>();
  const [filter, setFilter] = useState<Filter>("All");
  const [notice, setNotice] = useState("");
  const visible = coupons.filter(
    (coupon) => filter === "All" || state(coupon) === filter,
  );
  async function change(coupon: Coupon, action: CouponAction) {
    const prompt =
      action === "delete"
        ? "Permanently delete the unused promo " + coupon.id + "?"
        : action[0].toUpperCase() +
          action.slice(1) +
          " promo " +
          coupon.id +
          "?";
    if (busy || !window.confirm(prompt)) return;
    setNotice("");
    if (await manage(coupon.id, action)) {
      if (editing?.id === coupon.id) setEditing(undefined);
      const finished = {
        activate: "activated",
        deactivate: "deactivated",
        archive: "archived",
        restore: "restored",
        delete: "deleted",
      };
      setNotice(coupon.id + " " + finished[action] + ".");
    }
  }
  return (
    <section className="panel">
      <h2>Promo codes</h2>
      <div className="actions" aria-label="Promo code filters">
        {filters.map((value) => (
          <button
            key={value}
            type="button"
            className="button secondary"
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {value}
          </button>
        ))}
      </div>
      {notice && (
        <p role="status" className="accent">
          {notice}
        </p>
      )}
      {!visible.length && <p>No promo codes match this filter.</p>}
      <div className="stack">
        {visible.map((c) => (
          <article className="record-row" key={c.id}>
            <strong>{c.id}</strong>
            <StatusPill value={state(c)} />
            <span>
              {c.kind === "fixed" ? money(c.value) : c.value + "%"} ·{" "}
              {c.usage_count ?? 0}
              {c.max_uses ? " / " + c.max_uses : ""} uses
            </span>
            <small>
              {c.plan_id
                ? (plans.find((p) => p.id === c.plan_id)?.name ?? c.plan_id)
                : "All packages"}
              {c.minimum > 0 && " · Minimum " + money(c.minimum)}
              {c.expires_at &&
                " · Expires " +
                  new Intl.DateTimeFormat("en-IN", {
                    dateStyle: "medium",
                    timeStyle: "short",
                    timeZone: "Asia/Kolkata",
                  }).format(new Date(c.expires_at)) +
                  " IST"}
              {Boolean(c.booking_count) &&
                " · " + c.booking_count + " historical booking references"}
            </small>
            <div className="actions">
              {c.archived_at ? (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => void change(c, "restore")}
                >
                  Restore
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() => {
                      setEditing(c);
                      setNotice("");
                    }}
                  >
                    Edit
                  </button>
                  {c.active || state(c) !== "Expired" ? (
                    <button
                      type="button"
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        void change(c, c.active ? "deactivate" : "activate")
                      }
                    >
                      {c.active ? "Deactivate" : "Activate"}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="button secondary"
                    disabled={busy}
                    onClick={() => void change(c, "archive")}
                  >
                    Archive
                  </button>
                </>
              )}
              {c.booking_count === 0 && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy}
                  onClick={() => void change(c, "delete")}
                >
                  Delete
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {editing && (
        <button
          type="button"
          className="text-link"
          onClick={() => setEditing(undefined)}
        >
          New promo code
        </button>
      )}
      <form
        key={editing?.id ?? "new"}
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const kind = f.get("kind") as Coupon["kind"];
          setNotice("");
          const saved = await save({
            id: String(f.get("id")).toUpperCase(),
            kind,
            value: Math.round(
              Number(f.get("value")) * (kind === "fixed" ? 100 : 1),
            ),
            active: f.get("active") === "on",
            expires_at: f.get("expires")
              ? String(f.get("expires")) + ":00+05:30"
              : null,
            max_uses: f.get("uses") ? Number(f.get("uses")) : null,
            plan_id: String(f.get("plan")) || null,
            minimum: Math.round(Number(f.get("minimum")) * 100),
          });
          if (saved) {
            setNotice(String(f.get("id")).toUpperCase() + " saved.");
            setEditing(undefined);
          }
        }}
      >
        <h3>{editing ? "Edit " + editing.id : "Create a promo code"}</h3>
        <div className="custom-grid">
          <label>
            Code
            <input
              name="id"
              pattern="[A-Za-z0-9-]{3,24}"
              required
              defaultValue={editing?.id}
              readOnly={!!editing}
            />
          </label>
          <label>
            Discount type
            <select name="kind" defaultValue={editing?.kind ?? "percent"}>
              <option value="percent">Percentage</option>
              <option value="fixed">Fixed amount (₹)</option>
            </select>
          </label>
          <label>
            Discount (percent or ₹)
            <input
              type="number"
              name="value"
              min=".01"
              step=".01"
              required
              defaultValue={
                editing?.kind === "fixed" ? editing.value / 100 : editing?.value
              }
            />
          </label>
          <label>
            Minimum spend
            <input
              type="number"
              name="minimum"
              min="0"
              step=".01"
              defaultValue={(editing?.minimum ?? 0) / 100}
            />
          </label>
          <label>
            Expiry (IST)
            <input
              type="datetime-local"
              name="expires"
              defaultValue={
                editing?.expires_at
                  ? new Date(Date.parse(editing.expires_at) + 19800000)
                      .toISOString()
                      .slice(0, 16)
                  : undefined
              }
            />
          </label>
          <label>
            Usage limit
            <input
              type="number"
              name="uses"
              min="1"
              defaultValue={editing?.max_uses ?? undefined}
            />
          </label>
          <label>
            Package
            <select name="plan" defaultValue={editing?.plan_id ?? ""}>
              <option value="">All packages</option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              name="active"
              defaultChecked={editing?.active ?? true}
              type="checkbox"
            />{" "}
            Active
          </label>
        </div>
        {editing && (
          <p>
            Current discount{" "}
            {editing.kind === "fixed"
              ? money(editing.value)
              : editing.value + "%"}
          </p>
        )}
        <button className="button" disabled={busy}>
          Save Promo Code
        </button>
      </form>
    </section>
  );
}
