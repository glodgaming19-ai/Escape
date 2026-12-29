import { randomUUID } from "node:crypto";
import { db } from "./db";

export async function recordOperation(
  scope: "manual" | "scanner" | "delivery",
  stage: string,
  detail: string,
  rawCode?: string,
) {
  const operation_id = randomUUID();
  const code = rawCode && /^[A-Z0-9]{3,10}$/.test(rawCode) ? rawCode : null;
  const entry = {
    scope,
    operation_id,
    stage,
    detail,
    code,
    happened_at: new Date().toISOString(),
  };
  console.warn("Escape operation failed", entry);
  try {
    await db().from("arena_operations").upsert(entry);
  } catch {
    // The same sanitized entry is available in server logs if storage is down.
  }
  return operation_id;
}
