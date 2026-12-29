"use client";
import { useState } from "react";
import {
  requestStatus,
  api,
  money,
  stamp,
  stages,
  ended,
  ist,
  dateKey,
} from "./catalog";
import { balance, charge } from "./ledger";
import { Order, State, Ticket } from "./engine";
import { orderMargin } from "./finance";
import { Change, upload } from "./editor";
import { Documents, Breakdown } from "./checkout";
export const values = (f: HTMLFormElement) =>
  Object.fromEntries(new FormData(f)) as Record<string, string>;
export function RequestCard({ r, change }: { r: Ticket; change: Change }) {
  return (
    <details>
      <summary>
        {r.topic} · {r.name} · {requestStatus(r)}
      </summary>
      <p>
        {r.rating && (
          <strong>
            {r.rating}/5 · {r.area} ·{" "}
          </strong>
        )}
        {r.id} · {stamp(r.created)} · {r.email} · {r.order}
      </p>
      {!r.order && ["Game or accessory", "Waitlist"].includes(r.topic) && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            change("link", values(e.currentTarget).order, r.id);
          }}
        >
          <input name="order" placeholder="Verified order reference" required />
          <button className="icon">Link order</button>
        </form>
      )}
      {r.topic === "Waitlist" && (
        <div className="row">
          <a
            className="icon"
            href={
              "mailto:" +
              encodeURIComponent(r.email) +
              "?subject=Escape%20rental%20availability"
            }
          >
            Contact customer
          </a>
          <a className="icon" href="/rent" target="_blank" rel="noopener">
            Check dates & create order
          </a>
        </div>
      )}
      <p>
        {r.details} {r.topic === "Extension" && r.days + " extra days"}
      </p>
      {r.thread?.map((m, i) => (
        <p key={i}>
          <b>
            {m.from} · {stamp(m.at)}
          </b>{" "}
          {m.message}
        </p>
      ))}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const v = values(e.currentTarget);
          change(
            "request",
            { ...v, amount: Math.round(+v.amount * 100) },
            r.id,
          );
        }}
      >
        <label>
          Reply on private tracking page
          <textarea name="response" defaultValue={r.response} />
        </label>
        <div className="two">
          {r.topic === "Feedback" ? (
            <>
              <input type="hidden" name="amount" value="0" />
              <input type="hidden" name="kind" value="" />
            </>
          ) : (
            <>
              <label>
                Quote (₹)
                <input
                  name="amount"
                  type="number"
                  min="0"
                  step=".01"
                  defaultValue={r.amount / 100}
                  required
                />
              </label>
              <label>
                Approved inventory kind
                <input name="kind" defaultValue={r.kind} />
              </label>
            </>
          )}
          <label>
            Request status
            <select
              name="status"
              defaultValue={r.status === "New" ? "Reviewing" : r.status}
            >
              {(r.topic === "Feedback"
                ? [
                    "Reviewing",
                    "Awaiting customer response",
                    "Completed",
                    "Rejected",
                    "Declined",
                  ]
                : [
                    "Reviewing",
                    "Quoted",
                    "Accepted",
                    "Scheduled",
                    "Completed",
                    "Rejected",
                  ]
              ).map((v) => (
                <option key={v} value={v}>
                  {requestStatus({ topic: r.topic, status: v })}
                </option>
              ))}
            </select>
          </label>
        </div>
        {r.topic !== "Feedback" && (
          <small>
            For linked extensions and accepted equipment quotes, Scheduled
            updates the order and reserves inventory. Process other changes on
            the order itself.
          </small>
        )}
        <button className="btn">Update request</button>
      </form>
    </details>
  );
}
export function Detail({
  s,
  o,
  change,
  close,
}: {
  s: State;
  o: Order;
  change: Change;
  close: () => void;
}) {
  const [scan, setScan] = useState("");
  const [photos, save] = useState<string[]>([]),
    [msg, set] = useState(""),
    [busy, wait] = useState(false);
  const c = o.customer,
    b = balance(o),
    i = stages.indexOf(o.status),
    next = stages[i + 1],
    checklist = [
      "Console function",
      "Controller function",
      "Accessories",
      "Power and HDMI",
      "Games",
      "External condition",
      "Scratches and missing items recorded",
    ];
  const run = (op: string, value?: unknown) => change(op, value, o.id);
  return (
    <div className="stack">
      <div className="between">
        <button className="icon" onClick={close}>
          ← Back
        </button>
        <b>{o.id}</b>
        <strong>{o.status}</strong>
      </div>
      {o.gateway && (
        <article className="panel stack">
          <b>
            FamGateway · {o.gateway.state} · {money(o.gateway.amount)}
          </b>
          <span>
            Order {o.gateway.id || "unconfirmed"} · {stamp(o.gateway.started)}
          </span>
          {o.gateway.reason && (
            <strong>
              {o.gateway.reason} · Check merchant transactions before taking
              further payment.
            </strong>
          )}
          {o.gateway.utr && (
            <span>
              UTR {o.gateway.utr} · {o.gateway.transaction}
            </span>
          )}
          {o.gateway.id && !o.gateway.utr && (
            <button
              className="icon"
              disabled={busy}
              onClick={async () => {
                wait(true);
                try {
                  await api("reconcile", { id: o.id });
                  location.reload();
                } catch (e) {
                  alert((e as Error).message);
                } finally {
                  wait(false);
                }
              }}
            >
              Verify with FamGateway
            </button>
          )}
        </article>
      )}
      <div className="two">
        <article className="panel stack">
          <h3>{c.name}</h3>
          <span>
            {c.phone} · {c.email} {c.instagram}
          </span>
          <p>
            {c.address} · {c.locality} · {c.pin}
            <br />
            {c.instructions}
          </p>
          <b>
            {o.title} · {o.plan}
          </b>
          <p>
            {stamp(o.start)} → {stamp(o.end)} IST
          </p>
          <strong>{o.units.join(" · ")}</strong>
          <p>{o.items.concat(o.additionalTitles).join(" · ")}</p>
          {o.flagged && (
            <strong>Repeat request • verify with the renter</strong>
          )}
          {o.emailVerified
            ? "Email verified"
            : !ended.includes(o.status) && (
                <div className="row">
                  {!o.verified ? (
                    <button
                      className="btn ghost"
                      onClick={() => {
                        if (confirm("Have you verified the renter by phone?"))
                          run("verify", "phone");
                      }}
                    >
                      Verify phone
                    </button>
                  ) : (
                    "Phone verified"
                  )}
                  <button
                    className="btn ghost"
                    onClick={() => {
                      if (
                        confirm(
                          "Have you independently verified this email with the renter?",
                        )
                      )
                        run("verify", "email");
                    }}
                  >
                    Verify email
                  </button>
                </div>
              )}
          {i >= 0 && i < 14 && (
            <div className="row">
              {i === 6 ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const v = values(e.currentTarget);
                    run("transition", {
                      status: "Delivered",
                      pass: v.pass,
                      confirmed: true,
                    });
                  }}
                >
                  <label>
                    Handover pass
                    <input
                      required
                      name="pass"
                      placeholder="Scan or enter code"
                      value={scan}
                      onChange={(e) => setScan(e.target.value)}
                    />
                  </label>
                  <label>
                    Scan QR with a camera or pass image
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const url = URL.createObjectURL(f);
                        setScan("");
                        try {
                          const { BrowserQRCodeReader } =
                            await import("@zxing/browser");
                          const code = (
                            await new BrowserQRCodeReader().decodeFromImageUrl(
                              url,
                            )
                          ).getText();
                          const result = await api("scan", { pass: code });
                          if (result.id !== o.id) throw Error();
                          setScan(code);
                        } catch {
                          alert(
                            "Could not match this pass. Check the order or enter the pass manually.",
                          );
                        } finally {
                          URL.revokeObjectURL(url);
                        }
                      }}
                    />
                  </label>
                  <label className="check">
                    <input type="checkbox" required />
                    Renter and all equipment verified
                  </label>
                  <button className="btn">Confirm handover</button>
                </form>
              ) : (
                <button
                  className="btn"
                  onClick={() => run("transition", { status: next })}
                >
                  {next === "Approved" ? "Approve rental" : "Move to " + next}
                </button>
              )}
              {i === 6 && (
                <button
                  className="icon"
                  onClick={() => run("transition", { status: "Preparing" })}
                >
                  Delivery failed
                </button>
              )}
              {i < 7 && (
                <button
                  className="icon danger"
                  onClick={() => {
                    if (
                      confirm("Release the inventory and close this request?")
                    )
                      run("transition", {
                        status: i < 2 ? "Rejected" : "Cancelled",
                      });
                  }}
                >
                  {i < 2 ? "Reject" : "Cancel order"}
                </button>
              )}
            </div>
          )}
        </article>
        <article className="panel stack">
          <h3>
            {b.status} · {money(b.due)} outstanding
          </h3>
          <Breakdown q={o} />
          <p>
            Deposit held {money(b.held)} · Refunded {money(b.refunded)} ·
            Deductions {money(b.deductions)}
            <br />
            Projected contribution {money(orderMargin(s, o, true))}
          </p>
          <Documents
            id={o.id}
            invoice={o.invoice}
            paid={o.payments.some((p) => p.verified)}
          />
          {o.emailVerified && ["Invoice","Receipt"].filter(kind=>kind==="Invoice"?o.invoice:o.payments.some(p=>p.verified)).map(kind=>(
            <button key={kind}
              className="btn ghost"
              onClick={async () => {
                if (
                  !confirm("Send this "+kind.toLowerCase()+" to the verified customer email?")
                )
                  return;
                try {
                  const r = await fetch("/api/document", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      id: o.id,
                      kind,
                      send: true,
                    }),
                  });
                  alert(
                    r.ok
                      ? kind+" accepted by email provider"
                      : (await r.json().catch(()=>null))?.error || "Email unavailable. Check sender configuration.",
                  );
                } catch {
                  alert("Delivery could not be verified.");
                }
              }}
            >
              Email {kind.toLowerCase()}
            </button>
          ))}
          {!o.invoice && i >= 2 && (
            <button className="btn ghost" onClick={() => run("invoice")}>
              Generate invoice
            </button>
          )}
        </article>
      </div>
      <details open>
        <summary>Payments and deposit ledger</summary>
        {o.payments.map((p) => (
          <p key={p.reference}>
            {stamp(p.at)} · {p.type} · {money(p.amount)} · {p.reference} ·{" "}
            {p.settles && "settles " + p.settles + " · "}
            {p.method} · {p.verified ? "Verified" : "Unverified"} {p.evidence}
          </p>
        ))}
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget,
              v = values(form);
            if (
              await run("payment", {
                ...v,
                settles: v.settles || undefined,
                amount: Math.round(+v.amount * 100),
                verified: !!v.verified,
              })
            )
              form.reset();
          }}
        >
          <div className="two">
            <label>
              Type
              <select name="type">
                {[
                  "Rental",
                  "Deposit",
                  "Refund",
                  "Deposit refund",
                  "Deduction",
                  "Pending refund",
                  "Processing",
                  "Cancelled",
                  "Failed",
                ].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Amount (₹)
              <input
                name="amount"
                required
                type="number"
                step="0.01"
                min=".01"
              />
            </label>
            <label>
              Method
              <input name="method" required />
            </label>
            <label>
              Transaction reference
              <input name="reference" required />
            </label>
          </div>
          {b.pending > 0 && (
            <label>
              Pending refunds · {money(b.pending)}
              <select name="settles">
                <option value="">
                  Choose a reference when recording a refund
                </option>
                {o.payments
                  .filter((p) => p.type === "Pending refund")
                  .map((p) => (
                    <option key={p.reference} value={p.reference}>
                      {p.reference} · {money(p.amount - (p.settledAmount || 0))}{" "}
                      left
                    </option>
                  ))}
              </select>
              Use a new transaction reference for the verified refund.
            </label>
          )}
          <label>
            Evidence and reconciliation notes
            <input name="evidence" />
          </label>
          <label className="check">
            <input type="checkbox" name="verified" />I verified this entry
            against the transaction or reviewed evidence.
          </label>
          <small>
            Processing, cancelled and failed attempts never count as receipts.
            Give each attempt a unique internal reference. Enter the real
            transaction reference only after independent verification.
          </small>
          <button className="btn">Record entry</button>
        </form>
      </details>
      <details>
        <summary>Delivery, collection and internal notes</summary>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run("details", values(e.currentTarget));
          }}
        >
          <label>
            Delivery address
            <input name="address" defaultValue={c.address} required />
          </label>
          <label>
            Delivery staff
            <input name="driver" defaultValue={o.driver} />
          </label>
          <label>
            Route and collection arrangements
            <input name="route" defaultValue={o.route} />
          </label>
          <label>
            Internal notes
            <textarea name="notes" defaultValue={o.notes} />
          </label>
          <button className="btn">Save instructions</button>
        </form>
        {i >= 0 && i < 7 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const v = values(e.currentTarget);
              run("schedule", {
                start: Date.parse(v.time + ":00+05:30"),
                units: v.units
                  .split(",")
                  .map((x) => x.trim())
                  .filter(Boolean),
              });
            }}
          >
            <label>
              Agreed delivery time (IST)
              <input
                type="datetime-local"
                name="time"
                required
                defaultValue={new Date(o.start + 19800000)
                  .toISOString()
                  .slice(0, 16)}
              />
            </label>
            <label>
              Unit IDs in kit order, blank for automatic assignment
              <input name="units" defaultValue={o.units.join(",")} />
            </label>
            <button className="btn ghost">Reschedule & assign units</button>
          </form>
        )}
      </details>
      <details open={i === 5 || i === 12}>
        <summary>Inspections</summary>
        {o.checks.map((x) => (
          <div key={x.at}>
            <b>
              {x.type} · {stamp(x.at)}
            </b>
            <p>{x.details}</p>
            {x.photos.map((id) => (
              <a key={id} href={"/api/media?id=" + id} target="_blank">
                <img
                  width="100"
                  alt="Inspection evidence"
                  src={"/api/media?id=" + id}
                />
              </a>
            ))}
          </div>
        ))}
        {(i === 5 || i === 12) && (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget;
              if (
                await run("inspection", {
                  details: values(f).details,
                  photos,
                  checked: true,
                })
              ) {
                f.reset();
                save([]);
              }
            }}
          >
            <div className="two">
              {checklist.map((x) => (
                <label key={x} className="check">
                  <input required type="checkbox" />
                  {x}
                </label>
              ))}
            </div>
            <label>
              Condition report, defects and missing equipment
              <textarea name="details" required minLength={5} />
            </label>
            <label>
              Private evidence · {photos.length} files
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                onChange={async (e) => {
                  wait(true);
                  try {
                    for (const f of Array.from(e.target.files || [])) {
                      const x = await upload(f, true);
                      save((prev) => [...prev, x.id]);
                    }
                  } catch (e) {
                    set((e as Error).message);
                  } finally {
                    wait(false);
                  }
                }}
              />
            </label>
            {msg}
            <button className="btn" disabled={busy}>
              Save checklist
            </button>
          </form>
        )}
      </details>
      {s.requests
        .filter((r) => r.order === o.id)
        .map((r) => (
          <RequestCard key={r.id} r={r} change={change} />
        ))}
      <details>
        <summary>Agreement and activity</summary>
        <p>
          Version {o.agreement.version} accepted {stamp(o.agreement.at)}
        </p>
        {o.history.map((h, i) => (
          <p key={i}>
            {stamp(h.at)} · {h.event}
          </p>
        ))}
        {s.audit
          .filter((x) => x.target === o.id)
          .map((x) => (
            <p key={x.created_at}>
              {x.created_at} · {x.actor} · {x.activity}
            </p>
          ))}
      </details>
    </div>
  );
}
