import { admin } from "../../../../lib/admin";
import { productionSite } from "../../../../lib/site";
import {
  armed,
  DiagnosticFailure,
  startDiagnostic,
} from "../../../../lib/owner-gateway-check";

export async function POST(request: Request) {
  function result(status: number, code: string) {
    if (status !== 201) console.warn("Owner diagnostic", { status, code });
    return Response.json(
      { code },
      { status, headers: { "Cache-Control": "private, no-store" } },
    );
  }
  if (
    process.env.VERCEL_ENV !== "production" ||
    !process.env.FAMGATEWAY_DIAGNOSTIC_UNTIL ||
    request.headers.get("host") !== new URL(productionSite).host ||
    request.headers.get("origin") !== productionSite
  )
    return result(403, "origin");
  let user;
  try {
    user = await admin();
  } catch {
    return result(503, "auth");
  }
  if (user?.role !== "owner") return result(403, "session");
  if (!armed(user.role)) return result(409, "locked");
  if (
    request.headers.get("content-type") !== "application/json" ||
    Number(request.headers.get("content-length")) > 128
  )
    return result(400, "consent");
  const body = await request.json().catch(() => null);
  if (body?.approve !== "one-rupee") return result(400, "consent");
  try {
    await startDiagnostic(user);
    return result(201, "created");
  } catch (error) {
    if (error instanceof DiagnosticFailure)
      return result(error.status, error.message);
    return result(503, "unknown");
  }
}
