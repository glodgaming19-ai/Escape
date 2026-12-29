import { after } from "next/server";
import { deliver } from "./mail";
import { famGatewayConfig } from "../lib/famgateway-config";
import { db } from "../lib/db";
import { check } from "./config";
import { commit, readState } from "./store";
import {
  applyProof,
  enabled,
  hosted,
  openSession,
  verify,
  type Attempt,
} from "./gateway";
import type { Order, State } from "./engine";

export async function gatewayReady() {
  if (!enabled()) return false;
  const { data, error } = await db().rpc("rental_gateway_ready");
  return !error && data === true;
}

// Never repeat the network side effect during an optimistic concurrency retry.
async function persist(id: string, change: (s: State, o: Order) => boolean) {
  for (let n = 0; n < 4; n++) {
    const s = await readState();
    const o = s.orders.find((x) => x.id === id);
    check(o?.gateway, "No payment attempt.");
    const wasPaid = o.gateway.state === "paid";
    if (!change(s, o)) return o;
    try {
      await commit(s, "FamGateway", "UPI • " + o.gateway.state, id);
    } catch (error) {
      if (n === 3) throw error;
      continue;
    }
    // Schedule only after the winning commit, outside the retry path.
    if (!wasPaid && o.emailVerified && o.gateway.state === "paid")
      after(async () => {
        let accepted = false;
        try {
          const { rentalPdf } = await import("./pdf");
          accepted = (
            await deliver(
              o,
              await rentalPdf(o, "Receipt"),
              "Payment confirmed • Receipt",
            )
          ).ok;
        } catch {
          console.warn("Rental receipt generation failed");
          await deliver(o, undefined, "Payment confirmed");
        }
        if (o.product === "PRIVATE_TEST") {
          await persist(o.id, (_, current) => {
            if (
              current.gateway?.state !== "paid" ||
              current.gateway.receiptMail
            )
              return false;
            current.gateway.receiptMail = accepted ? "accepted" : "failed";
            return true;
          }).catch(() => console.warn("Test receipt status unavailable"));
        }
      });
    return o;
  }
  throw Error("Payment persistence unavailable");
}

export async function initialize(id: string, g: Attempt) {
  const result = await openSession(g, famGatewayConfig());
  try {
    await persist(id, (_, o) => {
      if (o.gateway!.state !== "creating") return false;
      o.gateway = result;
      if (result.state === "pending" && result.deadline! > Date.now()) {
        o.expires = result.deadline!;
      } else {
        o.status = "Expired";
        o.expires = 0;
        delete result.intent;
        if (result.state === "pending") result.state = "expired";
        o.history.push({
          at: Date.now(),
          event: "Checkout unavailable • contact Escape before retrying",
        });
      }
      return true;
    });
  } catch {
    // Allow staff to match a lost response without retaining the payment URL or key.
    console.error("Rental gateway attachment requires review", {
      rental: id,
      order: result.id,
    });
  }
}

export async function reconcile(
  o: Order,
  notice?: Parameters<typeof verify>[2],
) {
  const g = o.gateway;
  check(g?.id, "No linked payment order.");
  if (g.utr) {
    check(
      !notice ||
        (notice.transaction === g.transaction &&
          notice.utr === g.utr &&
          notice.amount === g.amount),
      "Conflicting payment notification.",
    );
    if (notice && o.product === "PRIVATE_TEST" && !g.signedAt)
      return persist(o.id, (_, current) => {
        const attempt = current.gateway!;
        check(
          attempt.id === notice.id &&
            attempt.utr === notice.utr &&
            attempt.transaction === notice.transaction &&
            attempt.amount === notice.amount,
          "Notification mismatch.",
        );
        if (attempt.signedAt) return false;
        attempt.signedAt = Date.now();
        return true;
      });
    return o;
  }
  const v = await verify(g, famGatewayConfig().apiKey, notice);
  if (notice && v.status !== "success") throw Error("Payment not verified yet");
  if (v.status === "pending") return o;
  return persist(o.id, (s, current) => {
    check(
      current.gateway &&
        current.gateway.id === g.id &&
        current.gateway.amount === g.amount,
      "Payment changed.",
    );
    if (current.gateway.utr && v.status === "success")
      check(
        current.gateway.utr === v.utr &&
          current.gateway.transaction === v.transaction,
        "Conflicting receipt.",
      );
    const changed = applyProof(s, current, v, Date.now());
    if (
      notice &&
      current.product === "PRIVATE_TEST" &&
      !current.gateway.signedAt
    ) {
      current.gateway.signedAt = Date.now();
      return true;
    }
    return changed;
  });
}
export function checkoutView(o: Order) {
  const g = o.gateway;
  if (!g) return;
  const active =
    g.state === "pending" &&
    g.deadline! > Date.now() &&
    o.status === "Pending Approval" &&
    enabled();
  return {
    state: g.state,
    amount: g.amount,
    deadline: g.deadline,
    serverTime: Date.now(),
    ...(active ? { intent: g.intent, checkout: hosted(g.id!) } : {}),
  };
}
