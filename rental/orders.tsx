"use client";
import { useEffect, useState } from "react";
import { api, money, stamp } from "./catalog";
import type { Order } from "./engine";
import { balance, charge } from "./ledger";
export function OrderPage({
  query,
  status,
  date,
  open,
  revision,
}: {
  query: string;
  status: string;
  date: string;
  open: (id: string) => void;
  revision: number;
}) {
  const [offset, move] = useState(0),
    [data, set] = useState<{ count: number; rows: Order[] }>(),
    [error, fail] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    fail("");
    set(undefined);
    const timer = setTimeout(
      () =>
        api("orders", { query, date, status, offset }, controller.signal)
          .then((value) => {
            if (!controller.signal.aborted) set(value);
          })
          .catch((e) => {
            if (!controller.signal.aborted) fail(e.message);
          }),
      query ? 180 : 0,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, date, status, offset, revision]);
  if (error) return <p role="alert">{error}</p>;
  if (!data) return <div className="skeleton" aria-label="Loading orders" />;
  return (
    <>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {[
                "Order",
                "Customer",
                "Status",
                "Delivery",
                "Return",
                "Rental",
                "Deposit",
                "Held",
                "Payment",
                "Due",
                "Driver",
                "Invoice",
              ].map((name) => (
                <th key={name}>{name}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.rows.map((o) => (
              <tr key={o.id}>
                <td>
                  <button className="icon" onClick={() => open(o.id)}>
                    {o.id}
                  </button>
                </td>
                <td>{o.customer.name}</td>
                <td>{o.status}</td>
                <td>{stamp(o.start)}</td>
                <td>{stamp(o.end)}</td>
                <td>{money(charge(o))}</td>
                <td>{money(o.deposit)}</td>
                <td>{money(balance(o).held)}</td>
                <td>{balance(o).status}</td>
                <td>{money(balance(o).due)}</td>
                <td>{o.driver}</td>
                <td>{o.invoice}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data.rows.length && (
        <p>
          No orders found. Clear filters or create a rental from the overview.
        </p>
      )}
      <div className="row">
        <button
          className="icon"
          disabled={!offset}
          onClick={() => move(offset - 20)}
        >
          Previous
        </button>
        <span>
          {data.count} orders · Page {1 + offset / 20}
        </span>
        <button
          className="icon"
          disabled={offset + 20 >= data.count}
          onClick={() => move(offset + 20)}
        >
          Next
        </button>
      </div>
    </>
  );
}
