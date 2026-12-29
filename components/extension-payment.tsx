"use client";
import { useEffect, useState } from "react";
import { duration } from "../lib/content";
import { CheckoutCard, type CheckoutDetails } from "./checkout-card";
import { send } from "./booking";
type Details = {
  state: string;
  reference: string;
  amount: number;
  minutes: number;
  expires: string;
  checkout: CheckoutDetails | null;
};
export function ExtensionPayment() {
  const [key, setKey] = useState("");
  const [data, setData] = useState<Details>();
  const [error, setError] = useState("");
  useEffect(() => {
    const value = window.location.hash.slice(1);
    setKey(value);
    send({ action: "extension status", key: value })
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  return (
    <div className="panel booking-panel">
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!data && !error && <p role="status">Opening private checkout…</p>}
      {data && (
        <>
          <h2>{duration(data.minutes)} extension</h2>
          <p>Booking {data.reference}</p>
          {data.checkout ? (
            <CheckoutCard
              details={data.checkout}
              total={data.amount}
              expires={data.expires}
              check={(checkProvider) =>
                send({
                  action: "extension status",
                  key,
                  statusOnly: true,
                  poll: checkProvider,
                })
              }
              complete={(state) => setData({ ...data, state, checkout: null })}
              submit={async () => {}}
            />
          ) : (
            <p role="status">
              {data.state === "verified"
                ? "Payment verified. Your session time and invoice have been updated."
                : data.state === "review"
                  ? "Payment needs staff review. Speak to the front desk before paying again."
                  : "This extension payment has expired. Ask the front desk for a new quote."}
            </p>
          )}
        </>
      )}
    </div>
  );
}
