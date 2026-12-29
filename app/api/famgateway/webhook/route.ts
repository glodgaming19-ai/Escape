import { receiveDiagnostic } from "../../../../lib/owner-gateway-check";
import { NextRequest } from "next/server";
import { famGatewayConfig } from "../../../../lib/famgateway-config";
import { signedNotice } from "../../../../rental/gateway";
import { reconcile } from "../../../../rental/gateway-service";
import { readState } from "../../../../rental/store";
import { traced } from "../../../../rental/monitor";

async function handle(req: NextRequest) {
  const fail = (status: number) => Response.json({ ok: false }, { status });
  if (req.headers.get("x-famgateway-event") !== "payment.success")
    return fail(400);
  if (!req.body || Number(req.headers.get("content-length")) > 16384)
    return fail(413);
  const reader = req.body.getReader(),
    chunks: Buffer[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 16384) {
      await reader.cancel();
      return fail(413);
    }
    chunks.push(Buffer.from(value));
  }
  const config = famGatewayConfig();
  const event = signedNotice(
    Buffer.concat(chunks),
    req.headers.get("x-famgateway-signature"),
    config.apiKey,
  );
  if (event.kind === "invalid signature") return fail(401);
  if (event.kind === "invalid event") return fail(400);
  if (event.kind === "test") return Response.json({ ok: true, test: true });
  // A checkout kill switch must not strand payments already in flight.
  if (process.env.VERCEL_ENV !== "production" || !config.configured)
    return fail(503);
  try {
    const state = await readState();
    const order = state.orders.find((o) => o.gateway?.id === event.id);
    if (!order)
      return (await receiveDiagnostic(event))
        ? Response.json({ ok: true })
        : fail(503);
    await reconcile(order, event);
    return Response.json({ ok: true });
  } catch {
    console.warn("Rental webhook reconciliation pending", { order: event.id });
    return fail(503);
  }
}
export const POST = traced("rental-webhook", handle);
