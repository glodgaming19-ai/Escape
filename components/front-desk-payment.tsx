"use client";
import { useRef } from "react";
export function FrontDeskPayment({
  total,
  paid,
  canReverse,
  save,
}: {
  total: number;
  paid: boolean;
  canReverse: boolean;
  save: (values: Record<string, unknown>) => Promise<unknown>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  if (paid && !canReverse) return null;
  return (
    <>
      <button
        className="button secondary"
        onClick={() => dialog.current?.showModal()}
      >
        {paid ? "Record offline reversal" : "Record offline payment"}
      </button>
      <dialog className="scanner-override" ref={dialog}>
        <form
          onSubmit={async (event) => {
            event.preventDefault();
            const f = new FormData(event.currentTarget);
            const ok = await save(
              paid
                ? {
                    action: "reverse offline",
                    confirmed: true,
                    note: f.get("note"),
                  }
                : {
                    action: "offline payment",
                    confirmed: true,
                    method: f.get("method"),
                    received: Math.round(Number(f.get("amount")) * 100),
                    utr: f.get("utr") || null,
                    note: f.get("note"),
                  },
            );
            if (ok) dialog.current?.close();
          }}
        >
          <h3>
            {paid ? "Confirm offline reversal" : "Confirm money received"}
          </h3>
          {!paid && (
            <>
              <label>
                Method
                <select name="method">
                  <option value="cash">Cash</option>
                  <option value="upi">Direct UPI</option>
                  <option value="other">Other offline</option>
                  <option value="complimentary">Complimentary</option>
                </select>
              </label>
              <label>
                Actual amount received (₹)
                <input
                  name="amount"
                  type="number"
                  min="0"
                  step=".01"
                  defaultValue={(total / 100).toFixed(2)}
                  required
                />
              </label>
              <label>
                Direct UPI reference (optional)
                <input name="utr" pattern="[0-9]{12}" maxLength={12} />
              </label>
            </>
          )}
          <label>
            {paid
              ? "Reason and refund reference"
              : "Notes (required for complimentary)"}
            <textarea
              name="note"
              required={paid}
              minLength={paid ? 5 : undefined}
              maxLength={500}
            />
          </label>
          {paid && (
            <p>
              This records a ledger correction and cancels the booking. Return
              funds separately if owed.
            </p>
          )}
          <label className="check">
            <input type="checkbox" required /> I confirm these details
          </label>
          <div className="actions">
            <button className="button" type="submit">
              Confirm
            </button>
            <button
              className="button secondary"
              type="button"
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
