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
};
export function CouponManager({
  coupons,
  plans,
  busy,
  save,
}: {
  coupons: Coupon[];
  plans: Plan[];
  busy: boolean;
  save: (values: Coupon) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState<Coupon>();
  return (
    <section className="panel">
      <h2>Promo codes</h2>
      <div className="actions">
        {coupons.map((c) => (
          <button
            key={c.id}
            className="button secondary"
            onClick={() => setEditing(c)}
          >
            {c.id} <StatusPill value={c.active ? "active" : "disabled"} />
          </button>
        ))}
        {editing && (
          <button className="text-link" onClick={() => setEditing(undefined)}>
            New promo code
          </button>
        )}
      </div>
      <form
        key={editing?.id ?? "new"}
        onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          const kind = f.get("kind") as Coupon["kind"];
          await save({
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
        }}
      >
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
