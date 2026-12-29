"use client";
import { useState } from "react";
import { api } from "./catalog";
import type { State } from "./engine";

export function PrivatePackage({
  state,
  refresh,
}: {
  state: State;
  refresh: () => Promise<void>;
}) {
  const [prior, setPrior] = useState(""),
    [link, setLink] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const order = state.orders.find((o) => o.product === "PRIVATE_TEST");
  async function run(form?: FormData) {
    setBusy(true);
    setError("");
    try {
      if (!form) {
        setPrior((await api("priorPayment")).prior);
        return;
      }
      const result = await api("offer", {
        title: form.get("title"),
        email: form.get("email"),
        approved: form.has("approved"),
        prior,
        revision: state.revision,
      });
      setLink(result.link);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel stack">
      <h3>Private checkout test · ₹1</h3>
      <p>
        One real UPI payment. No equipment, fulfilment or rental revenue. Keep
        public bookings paused.
      </p>
      {order ? (
        <p>
          {order.title} · {order.id} · {order.status} · {order.gateway?.state}
          <br />
          Signed webhook · {order.gateway?.signedAt ? "matched" : "pending"}
          <br />
          Receipt email ·{" "}
          {order.gateway?.receiptMail === "accepted"
            ? "accepted by Resend"
            : order.gateway?.receiptMail || "pending"}
        </p>
      ) : link ? (
        <label>
          Private link · one hour · share only with the invited payer
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
        </label>
      ) : !prior ? (
        <button
          type="button"
          disabled={busy}
          className="btn"
          onClick={() => run()}
        >
          {busy ? "Checking…" : "Check previous ₹1 payment"}
        </button>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            run(new FormData(e.currentTarget));
          }}
        >
          <p>
            Earlier FamGateway order · {prior}. Confirm this against
            Transactions and your receiving statement.
          </p>
          <label>
            Package name
            <input
              required
              name="title"
              maxLength={48}
              defaultValue="Customer checkout"
            />
          </label>
          <label>
            Invited payer email
            <input type="email" required name="email" />
          </label>
          <label>
            <input type="checkbox" name="approved" required /> I reconciled the
            earlier attempt and have separate approval for this independent
            payer and one real ₹1 payment.
          </label>
          <button disabled={busy} className="btn">
            {busy
              ? "Saving…"
              : state.config.privateOffer
                ? "Replace unused link"
                : "Create private link"}
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
