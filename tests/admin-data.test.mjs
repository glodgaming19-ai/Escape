import { test } from "node:test";
import assert from "node:assert/strict";
import { isSchemaError, readAdminDatasets } from "../lib/admin-data.ts";
import { allowedOrigin } from "../lib/request-origin.ts";

test("a failed Supabase dashboard dataset does not block successful datasets", async (t) => {
  const log = t.mock.method(console, "error", () => {});
  const ok = (data) => Promise.resolve({ data, error: null });
  const { datasets, unavailable } = await readAdminDatasets({
    packages: ok([{ id: "quick" }]),
    bookings: Promise.resolve({
      data: null,
      error: { code: "42703", message: "private detail" },
    }),
    inbox: Promise.reject(new Error("private detail")),
    payments: ok([]),
  });
  assert.deepEqual(datasets, { packages: [{ id: "quick" }], payments: [] });
  assert.deepEqual(unavailable, ["bookings", "inbox"]);
  assert.match(JSON.stringify(log.mock.calls[0].arguments), /42703/);
  assert.doesNotMatch(JSON.stringify(log.mock.calls), /private detail/);
  assert.equal(isSchemaError("PGRST204"), true);
  assert.equal(isSchemaError("42501"), false);
});

test("own HTTPS host is accepted even when Next constructs an internal URL", () => {
  const request = (origin, host) => ({
    headers: new Headers({ origin, host }),
    nextUrl: new URL("http://localhost:3000/api/admin"),
  });
  for (const host of ["escape.glodcore.in", "www.glodcore.in"]) {
    assert.equal(allowedOrigin(request("https://" + host, host), true), true);
    assert.equal(
      allowedOrigin(request("https://other.example", host), true),
      false,
    );
  }
  assert.equal(
    allowedOrigin(
      request("https://www.glodcore.in", "escape.glodcore.in"),
      true,
    ),
    false,
  );
});
