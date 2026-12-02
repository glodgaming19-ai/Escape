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
  const start = performance.now();
  const client = db();
  let stage = "session tick";
  async function record(
    outcome: "success" | "failure",
    reconciled: number | null,
  ) {
    try {
      const { error } = await client.rpc("arena_record_maintenance", {
        p_outcome: outcome,
        p_stage: stage,
        p_duration: Math.round(performance.now() - start),
        p_reconciled: reconciled,
      });
      if (error) console.warn("Maintenance evidence write failed", error.code);
    } catch {
      console.warn("Maintenance evidence write unavailable");
    }
  }
  try {
    for (const [operation, label] of [
      ["arena_session_tick", "session tick"],
      ["arena_expire_extensions", "extension expiry"],
      ["arena_expire_checkout", "checkout expiry"],
    ]) {
      stage = label;
      if ((await client.rpc(operation)).error) throw Error();
    }
    stage = "alerts or reconciliation";
    const [pushes, reconciled] = await Promise.all([
      sendAlerts(),
      reconcileRecentOrders(),
    ]);
    stage = "delivery retries";
    await dispatchTicketDeliveries();
    stage = "complete";
    await record("success", reconciled);
    return Response.json(
      { ok: true, pushes, reconciled },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    await record("failure", null);
    return Response.json({ error: "Maintenance failed." }, { status: 503 });
  }
}
