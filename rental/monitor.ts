import type { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
type Sample = { route: string; ms: number; status: number };
const runtime = globalThis as typeof globalThis & { escapeTimings?: Sample[] };
const samples = (runtime.escapeTimings ??= []);
export function measure(route: string, ms: number, status = 200) {
  samples.push({ route, ms, status });
  if (samples.length > 500) samples.shift();
}
export function health() {
  return [...new Set(samples.map((s) => s.route))].map((route) => {
    const values = samples
      .filter((s) => s.route === route)
      .sort((a, b) => a.ms - b.ms);
    const percentile = (p: number) =>
      Number(values[Math.ceil(values.length * p) - 1].ms.toFixed(3));
    return {
      route,
      count: values.length,
      errorRate:
        (
          (100 * values.filter((v) => v.status >= 400).length) /
          values.length
        ).toFixed(1) + "%",
      errors: values.filter((v) => v.status >= 400).length,
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
    };
  });
}
export function traced(
  route: string,
  handler: (req: NextRequest) => Promise<Response>,
) {
  return async (req: NextRequest) => {
    const start = performance.now(),
      requestId = randomUUID();
    let response: Response;
    try {
      response = await handler(req);
    } catch {
      response = Response.json(
        { error: "Service unavailable. Please retry." },
        { status: 503 },
      );
    }
    const ms = Math.round(performance.now() - start);
    const operation = response.headers.get("X-Operation") || route;
    response.headers.delete("X-Operation");
    measure(operation, ms, response.status);
    response.headers.set("X-Request-ID", requestId);
    response.headers.set("Cache-Control", "private, no-store");
    console.info(
      JSON.stringify({
        timestamp: new Date().toISOString(),
        level: response.status >= 400 ? "warn" : "info",
        route,
        operation,
        requestId,
        status: response.status,
        ms,
      }),
    );
    return response;
  };
}
