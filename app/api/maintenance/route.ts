import { dispatchTicketDeliveries } from "../../../lib/ticket-delivery";
import { createHash, timingSafeEqual } from "node:crypto";
import { reconcileRecentOrders } from "../../../lib/famgateway";
import { sendAlerts } from "../../../lib/alerts";
import { configured, db, localMode } from "../../../lib/db";
export const dynamic = "force-dynamic";
const digest = (data: string) => createHash("sha256").update(data).digest();
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !configured() || localMode())
    return Response.json(
      { error: "Scheduler is not configured." },
      { status: 503 },
    );
  if (
    !timingSafeEqual(
      digest(request.headers.get("authorization") || ""),
      digest("Bearer " + secret),
    )
  )
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  try {
    const client = db();
    const session = await client.rpc("arena_session_tick");
    const holds = await client.rpc("arena_expire_extensions");
    const checkouts = await client.rpc("arena_expire_checkout");
    if (session.error || holds.error || checkouts.error)
      return Response.json({ error: "Maintenance failed." }, { status: 503 });
    const [pushes, reconciled] = await Promise.all([
      sendAlerts(),
      reconcileRecentOrders(),
    ]);
    await dispatchTicketDeliveries();
    return Response.json(
      { ok: true, pushes, reconciled },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return Response.json({ error: "Maintenance failed." }, { status: 503 });
  }
}
