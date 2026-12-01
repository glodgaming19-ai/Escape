import { db } from "../../../../lib/db";
import { famGatewayEnabled, verifyOrder } from "../../../../lib/famgateway";
import {
  gatewayEvent,
  validSignature,
} from "../../../../lib/famgateway-protocol";

export async function POST(request: Request) {
  if (!famGatewayEnabled())
    return Response.json(
      { error: "Integration unavailable." },
      { status: 503 },
    );
  const raw = Buffer.from(await request.arrayBuffer());
  if (raw.length > 16000)
    return Response.json({ error: "Payload too large." }, { status: 413 });
  if (
    !validSignature(
      raw,
      request.headers.get("x-famgateway-signature"),
      process.env.FAMGATEWAY_API_KEY!.trim(),
    )
  )
    return Response.json({ error: "Invalid signature." }, { status: 401 });
  try {
    const event = gatewayEvent.safeParse(JSON.parse(raw.toString("utf8")));
    if (!event.success)
      return Response.json({ error: "Invalid event." }, { status: 400 });
    const { order_id, utr } = event.data;
    const { data, error } = await db()
      .from("gateway_orders")
      .select("state")
      .eq("order_id", order_id)
      .maybeSingle();
    if (error || !data)
      return Response.json(
        { error: "Order not yet available." },
        { status: 503 },
      );
    if (data.state === "verified" || data.state === "review")
      return Response.json({ ok: true });
    const state = await verifyOrder(order_id, "webhook", utr);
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
