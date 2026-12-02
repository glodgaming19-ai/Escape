import { NextResponse } from "next/server";
import { availabilityMessage } from "./availability";
import type { db } from "./db";

export async function readAvailability(
  client: ReturnType<typeof db>,
  args: {
    p_kind: string;
    p_plan: string;
    p_first?: string;
    p_last?: string;
    p_preferred?: string;
    p_minutes?: number;
    p_start?: string;
    p_override?: boolean;
  },
  started: number,
) {
  const begin = performance.now();
  const result = await client.rpc("arena_read_availability", args);
  if (result.error?.code === "PGRST202" || result.error?.code === "42883")
    return null;
  if (result.error || !result.data)
    return NextResponse.json(
      { error: "Could not check live availability. Try again shortly." },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  const { data, cleanupMs, availabilityMs } = result.data;
  const timings = [
    ["server", performance.now() - started],
    ["database", performance.now() - begin],
    ["cleanup", Number(cleanupMs)],
    ["compute", Number(availabilityMs)],
  ]
    .map(
      ([name, elapsed]) =>
        name + ";dur=" + Math.max(0, Number(elapsed) || 0).toFixed(1),
    )
    .join(", ");
  return NextResponse.json(
    args.p_kind === "time"
      ? {
          ...data,
          error: data.reason
            ? availabilityMessage(data.reason, data)
            : undefined,
        }
      : data,
    { headers: { "Cache-Control": "no-store", "Server-Timing": timings } },
  );
}
