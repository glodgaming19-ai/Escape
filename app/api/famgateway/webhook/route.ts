import { after } from "next/server";
import { dispatchTicketDeliveries } from "../../../../lib/ticket-delivery";
import { db } from "../../../../lib/db";
import {
  famGatewayEnabled,
  verifyOrder,
  verifyOrphanOrder,
} from "../../../../lib/famgateway";
import { readSignedGatewayEvent } from "../../../../lib/famgateway-protocol";

export async function POST(request: Request) {
  if (!famGatewayEnabled())
    return Response.json(
      { error: "Integration unavailable." },
      { status: 503 },
    );
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 16000)
    return Response.json({ error: "Payload too large." }, { status: 413 });
  const signed = readSignedGatewayEvent(
    raw,
    request.headers.get("x-famgateway-signature"),
    process.env.FAMGATEWAY_API_KEY!.trim(),
  );
  if (signed.kind === "invalid signature")
    return Response.json({ error: "Invalid signature." }, { status: 401 });
  if (signed.kind === "invalid event")
    return Response.json({ error: "Invalid event." }, { status: 400 });
  if (signed.kind === "test") return Response.json({ ok: true, test: true });
  try {
    const { order_id, utr } = signed.event;
    const { data, error } = await db()
      .from("gateway_orders")
      .select("state,booking_id,purpose")
      .eq("order_id", order_id)
      .maybeSingle();
    if (error) throw Error("Could not check the order.");
    if (data?.state === "verified" || data?.state === "review")
      return Response.json({ ok: true });
    const state = data
      ? await verifyOrder(order_id, "webhook", utr)
      : await verifyOrphanOrder(order_id, utr);
    if (state === "verified" && data?.purpose === "booking")
      after(() => dispatchTicketDeliveries(data.booking_id));
    if (!state)
      return Response.json(
        { error: "Order not yet available." },
        { status: 503 },
      );
    return state === "pending" || state === "expired"
      ? Response.json(
          { error: "Awaiting authoritative verification." },
          { status: 503 },
        )
      : Response.json({ ok: true, state });
  } catch {
    return Response.json({ error: "Please retry." }, { status: 503 });
  }
}
