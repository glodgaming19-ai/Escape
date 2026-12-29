type DatabaseResult = {
  data: unknown;
  error: { code?: string } | null;
};

export function isSchemaError(code?: string) {
  return [
    "42703",
    "42P01",
    "42883",
    "PGRST202",
    "PGRST204",
    "PGRST205",
  ].includes(code ?? "");
}

export function logAdminRead(dataset: string, code?: string) {
  // Keep operation names and normalized codes. PostgREST messages can include row values.
  const safeCode =
    code && /^(?:[0-9A-Z]{5}|PGRST\d{3})$/.test(code) ? code : "unclassified";
  console.error("Admin data read failed", { dataset, code: safeCode });
}

export async function readAdminDatasets(
  queries: Record<string, PromiseLike<DatabaseResult>>,
) {
  const entries = Object.entries(queries);
  const results = await Promise.allSettled(entries.map(([, result]) => result));
  const datasets: Record<string, unknown> = {};
  const unavailable: string[] = [];
  for (const [index, [key]] of entries.entries()) {
    const result = results[index];
    if (
      result.status === "fulfilled" &&
      !result.value.error &&
      result.value.data !== null
    ) {
      datasets[key] = result.value.data;
    } else {
      unavailable.push(key);
      logAdminRead(
        key,
        result.status === "fulfilled" ? result.value.error?.code : undefined,
      );
    }
  }
  return { datasets, unavailable };
}
