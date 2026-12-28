// Offline production-build harness. Chromium requests are fulfilled only by loopback.
// Every server-side fetch is a fixture, including Auth, PostgREST and FamGateway.
const assert = require("node:assert/strict");
const http = require("node:http");
const { chromium } = require("playwright-core");
const origin = "https://www.glodcore.in",
  path = "/admin/gateway-check";
Object.assign(process.env, {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  SITE_URL: origin,
  SUPABASE_URL: "https://ljmjxhjummdkqsyvjeaj.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "fixture",
  FAMGATEWAY_API_KEY: "fixture",
  ESCAPE_UPI_ID: "merchant@fam",
  FAMGATEWAY_LIVE_ENABLED: "true",
  RENTAL_FAMGATEWAY_ENABLED: "false",
  RENTAL_BOOKINGS_ENABLED: "false",
  FAMGATEWAY_DIAGNOSTIC_UNTIL: new Date(Date.now() + 1800000).toISOString(),
  NEXT_TELEMETRY_DISABLED: "1",
});
let row,
  mode = "ok",
  posts = 0,
  role = "owner";
const stamp = (delta) =>
  new Date(Date.now() + 19800000 + delta)
    .toISOString()
    .replace(/(....)-(..)-(..)T(..:..:..).*/, "$3-$2-$1 $4");
global.fetch = async (input, init = {}) => {
  const url = new URL(input.url || input);
  const json = Response.json.bind(Response);
  if (url.pathname === "/auth/v1/user")
    return json({ id: "mock", email_confirmed_at: "yes" });
  if (url.pathname.endsWith("/rpc/rental_role")) return json(role);
  if (url.pathname === "/rest/v1/owner_gateway_check") {
    if (init.method === "POST") {
      if (mode === "storage") return json({ code: "42501" }, { status: 403 });
      if (row) return json({ code: "23505" }, { status: 409 });
      row = {};
      return new Response(null, { status: 201 });
    }
    if (init.method === "PATCH") {
      if (mode === "save") return json({ code: "42501" }, { status: 403 });
      Object.assign(row, JSON.parse(init.body));
      return json(row);
    }
    return json(row ? [row] : []);
  }
  if (url.href === "https://famgateway.in/api/create-order") {
    posts++;
    assert.equal(JSON.parse(init.body).amount, 1);
    await new Promise((resolve) => setTimeout(resolve, 600));
    const id = "fg_123ABC";
    return json({
      status: "success",
      data: {
        order_id: id,
        upi_id: "merchant@fam",
        amount: 1,
        payable_amount: mode === "mismatch" ? 1.01 : 1,
        checkout_url: "https://famgateway.in/pay.php?order_id=" + id,
        upi_intent: "upi://pay?pa=merchant@fam&tn=" + id + "&am=1&cu=INR",
        created_at_ist: stamp(0),
        expires_at_ist: stamp(300000),
      },
    });
  }
  throw Error("Blocked external fetch " + url.pathname);
};
const next = require("next")({ dev: false, hostname: "127.0.0.1", port: 3422 });
const server = http.createServer((req, res) =>
  next.getRequestHandler()(req, res),
);
(async () => {
  await next.prepare();
  await new Promise((resolve) => server.listen(3422, "127.0.0.1", resolve));
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(12000);
    await page
      .context()
      .addCookies([{ name: "escape_admin", value: "fixture", url: origin }]);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") console.log(msg.text().slice(0, 220));
    });
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== origin) return route.abort();
      const headers = {
        ...req.headers(),
        host: url.host,
        cookie: "escape_admin=fixture",
        "accept-encoding": "identity",
        "x-forwarded-proto": "https",
      };
      if (req.method() === "POST" && mode === "origin")
        headers.origin = "https://untrusted.invalid";
      if (req.method() === "POST" && mode === "network") return route.abort();
      const response = await page.request.fetch(
        "http://127.0.0.1:3422" + url.pathname + url.search,
        {
          headers,
          method: req.method(),
          data: req.postDataBuffer() || undefined,
          maxRedirects: 0,
        },
      );
      if (req.method() === "POST") console.log("HTTP", response.status());
      await route.fulfill({ response });
    });
    const button = page.getByRole("button", { name: /Create one/ });
    async function ready() {
      await page.goto(origin + path + "?utm_source=chatgpt.com");
      await button.waitFor();
      assert.ok(await button.isDisabled());
      await page.getByRole("checkbox").check();
    }
    await ready();
    await button.click();
    await page.getByText(/Please wait and do not submit/).waitFor();
    assert.ok(
      await page.getByRole("button", { name: /Creating order/ }).isDisabled(),
    );
    await page.getByText(/Order created. Awaiting/).waitFor();
    assert.equal(
      await page
        .getByRole("link", { name: /Open FamGateway/ })
        .getAttribute("href"),
      "https://famgateway.in/pay.php?order_id=fg_123ABC",
    );
    await page.reload();
    await page.getByText(/Already claimed/).waitFor();
    assert.equal(await button.count(), 0);
    assert.equal(posts, 1);
    for (const [scenario, message, count] of [
      ["session", "session expired", 0],
      ["origin", "origin rejected", 0],
      ["storage", "database could not confirm", 0],
      ["race", "attempt already exists", 0],
      ["network", "server response could not be confirmed", 0],
      ["mismatch", "checkout validation failed", 1],
      ["save", "Could not save", 1],
    ]) {
      mode = scenario;
      role = "owner";
      row = undefined;
      const before = posts;
      await ready();
      if (mode === "session") role = "admin";
      if (mode === "race") row = {};
      await button.click();
      await page.getByRole("alert").filter({ hasText: message }).waitFor();
      assert.ok(
        await page
          .getByRole("button", { name: "Creation stopped" })
          .isDisabled(),
      );
      assert.equal(posts - before, count);
    }
    assert.deepEqual(errors, []);
    console.log(
      "PASS Owner click, loading, success, reload, lost session, storage, duplicate, network, wrong amount and persistence failure",
    );
  } finally {
    await browser.close();
  }
})().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
