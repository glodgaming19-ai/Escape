// Offline production-build harness. Chromium requests are fulfilled only by loopback.
// Every server-side fetch is a fixture, including Auth, PostgREST and FamGateway.
const assert = require("node:assert/strict");
const http = require("node:http");
const { chromium } = require("playwright-core");
const origin = "https://www.glodcore.in";
Object.assign(process.env, {
  NODE_ENV: "production",
  VERCEL_ENV: "production",
  SITE_URL: origin,
  SUPABASE_URL: "https://ljmjxhjummdkqsyvjeaj.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "fixture",
  FAMGATEWAY_API_KEY: "fixture",
  ESCAPE_UPI_ID: "merchant@fam",
  FAMGATEWAY_LIVE_ENABLED: "true",
  RENTAL_FAMGATEWAY_ENABLED: "true",
  RENTAL_BOOKINGS_ENABLED: "false",
  RESEND_API_KEY: "fixture",
  TICKET_EMAIL_FROM: "mock@example.test",
  NEXT_TELEMETRY_DISABLED: "1",
});

const crypto = require("node:crypto"),
  { Readable } = require("node:stream");
const { defaults } = require("../rental/config.ts");
const { finance } = require("../rental/finance.ts");
const config = structuredClone(defaults);
const date = (n) =>
  new Date(Date.now() + 19800000 + n * 86400000).toISOString().slice(0, 10);
Object.assign(config.settings, {
  opens: date(-1),
  closes: date(5),
  earliest: date(1),
  latestReturn: date(7),
  deliveryEnabled: true,
  policiesApproved: true,
  paused: true,
});
config.areas = [
  { locality: "Sample", pin: "411001", enabled: true, distanceKm: 1 },
];
let state = {
    config,
    revision: 5,
    orders: [],
    expenses: [],
    requests: [],
    audit: [],
  },
  posts = 0,
  role = "owner",
  paid = false,
  challenge,
  otp,
  orderBody,
  prior = "pending";
const messages = [];
const event = {
  order_id: "fg_123ABC",
  status: "success",
  event: "payment.success",
  amount: 1,
  payable_amount: 1,
  transaction_id: "fixture_txn",
  utr: "123456789012",
};
const old = "fg_OLD123";
require("node:https").get = (input, options, callback) => {
  const u = new URL(input);
  assert.equal(u.origin, "https://famgateway.in");
  assert.equal(options.headers["X-Api-Key"], "fixture");
  const id = u.searchParams.get("order_id");
  const result =
    id === old
      ? { status: prior, order_id: id }
      : paid
        ? event
        : { status: "pending", order_id: id };
  const stream = Readable.from([Buffer.from(JSON.stringify(result))]);
  stream.statusCode = 200;
  process.nextTick(() => callback(stream));
  return stream;
};
require("node:module").syncBuiltinESMExports();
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

  const body = JSON.parse(init.body || "{}");
  if (url.pathname === "/rest/v1/owner_gateway_check") {
    assert.equal(init.method, "GET");
    return json([{ provider_id: old, deadline: Date.now() - 1000 }]);
  }
  if (url.hostname === "api.resend.com") {
    messages.push(body);
    if (!body.attachments) otp = body.text.match(/\b\d{6}\b/)[0];
    return json({ id: "mock" });
  }
  switch (url.pathname.split("/").pop()) {
    case "consume_limit":
    case "rental_gateway_ready":
      return json(true);
    case "rental_view":
    case "rental_read":
      return json(state);
    case "rental_catalog":
      return json(state.config);
    case "rental_commit":
      if (body.expected !== state.revision) return json(false);
      state = { ...state, ...body.payload, revision: state.revision + 1 };
      return json(true);
    case "arena_customer_challenge":
      challenge = body.p_digest;
      return json(true);
    case "arena_customer_verify":
      return json(challenge === body.p_digest);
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
        payable_amount: 1,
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
        cookie: role === "owner" ? "escape_admin=fixture" : "",
        "accept-encoding": "identity",
        "x-forwarded-proto": "https",
      };
      const response = await page.request.fetch(
        "http://127.0.0.1:3422" + url.pathname + url.search,
        {
          headers,
          method: req.method(),
          data: req.postDataBuffer() || undefined,
          maxRedirects: 0,
        },
      );
      if (req.method() === "POST" && url.pathname === "/api/rentals") {
        const body = req.postDataJSON();
        if (body.action === "order") orderBody = body;
        if (!response.ok())
          console.log(body.action, response.status(), await response.text());
      }
      await route.fulfill({ response });
    });
    const api = async (data) =>
      page.request.post("http://127.0.0.1:3422/api/rentals", {
        headers: {
          host: "www.glodcore.in",
          origin,
          cookie: role === "owner" ? "escape_admin=fixture" : "",
        },
        data,
      });
    await page.goto(origin + "/admin");
    await page.getByText("Products", { exact: true }).first().click();
    const previous = page.getByRole("button", {
      name: "Check previous ₹1 payment",
    });
    await previous.click();
    await page.getByText(/Earlier payment pending/).waitFor();
    prior = "expired";
    await previous.click();
    await page.getByLabel("Invited payer email").fill("sample@example.test");
    await page.getByLabel(/I reconciled/).check();
    await page.getByText("Create private link", { exact: true }).click();
    const link = await page.getByLabel(/Private link ·/).inputValue();
    assert.ok(link.startsWith(origin + "/rent#test="));
    role = "guest";
    await page.context().clearCookies();
    assert.equal((await api({ action: "priorPayment" })).status(), 401);
    assert.equal(
      (await api({ action: "calendar", product: "PS5", days: 1 })).status(),
      503,
    );
    assert.equal(
      (await api({ action: "privateShop", invite: "0".repeat(64) })).status(),
      409,
    );
    const invite = link.split("=")[1];
    assert.equal(
      (
        await api({ action: "calendar", product: "PS5", days: 1, invite })
      ).status(),
      409,
    );
    assert.equal(
      (
        await api({
          action: "checkoutCode",
          invite,
          email: "another@example.test",
        })
      ).status(),
      409,
    );
    await page.goto(link);
    await page
      .getByText("Slots available for 1 day", { exact: true })
      .waitFor();
    const nextStep = () => page.locator(".summary .btn").click();
    await nextStep();
    await nextStep();
    await page.locator('button[title^="' + date(1) + '"]').click();
    await page.getByRole("button", { name: /10:00 am/i }).click();
    await nextStep();
    await nextStep();
    await page.getByLabel("Locality").fill("Sample");
    await page.getByLabel("PIN code").fill("411001");
    await page.getByText("Check eligibility", { exact: true }).click();
    for (const [key, v] of [
      ["Full name", "Sample Renter"],
      ["Mobile number", "9876543210"],
      ["Email", "sample@example.test"],
      ["Delivery address", "Sample address"],
    ])
      await page.getByLabel(key).fill(v);
    await page.getByText("Review order", { exact: true }).click();
    await page.getByText("Continue to payment", { exact: true }).click();
    for (const c of await page.getByRole("checkbox").all()) await c.check();
    await page.getByText("Send email code", { exact: true }).click();
    const code = page.getByLabel(/Email code ·/);
    await code.waitFor();
    await code.fill(otp);
    await page.getByRole("button", { name: /Reserve & pay/ }).click();
    await page
      .locator(
        'img[alt="UPI payment QR for this rental"][src^="data:image/png"]',
      )
      .waitFor();
    assert.equal(
      await page.getByText("Open FamGateway checkout").getAttribute("href"),
      "https://famgateway.in/pay.php?order_id=fg_123ABC",
    );
    assert.equal(state.orders.length, 1);
    assert.equal(state.config.settings.paused, true);
    assert.deepEqual(state.orders[0].units, []);
    const replay = await (await api(orderBody)).json();
    assert.equal(replay.id, state.orders[0].id);
    assert.equal(
      (await api({ ...orderBody, requestKey: crypto.randomUUID() })).status(),
      409,
    );
    assert.equal((await api({ ...orderBody, expected: 1 })).status(), 409);
    assert.equal(posts, 1);
    const raw = JSON.stringify(event);
    const webhook = (signature) =>
      page.request.post("http://127.0.0.1:3422/api/famgateway/webhook", {
        data: raw,
        headers: {
          "x-famgateway-event": "payment.success",
          "x-famgateway-signature": signature,
        },
      });
    assert.equal((await webhook("bad")).status(), 401);
    paid = true;
    const sig = crypto
      .createHmac("sha256", "fixture")
      .update(raw)
      .digest("hex");
    assert.equal((await webhook(sig)).status(), 200);
    assert.equal((await webhook(sig)).status(), 200);
    await page
      .getByRole("heading", { name: "Confirmed", exact: true })
      .waitFor();
    assert.equal(state.orders[0].payments.length, 1);
    assert.equal(finance(state, Date.now()).revenue, 0);
    assert.equal(messages.length, 2);
    assert.ok(state.orders[0].gateway.signedAt);
    assert.equal(state.orders[0].gateway.receiptMail, "accepted");
    assert.equal(
      Buffer.from(messages[1].attachments[0].content, "base64")
        .subarray(0, 4)
        .toString(),
      "%PDF",
    );
    const receipt = token => page.request.post("http://127.0.0.1:3422/api/document", {
      headers: {host:"www.glodcore.in",origin},
      data: {kind:"Receipt",id:replay.id,token},
    });
    assert.equal((await receipt("invalid")).status(),404);
    const pdf = await receipt(replay.token);
    assert.equal(pdf.status(),200);
    assert.equal((await pdf.body()).subarray(0,4).toString(),"%PDF");
    role = "owner";
    assert.equal(
      (await (await api({ action: "admin" })).json()).orders[0].status,
      "Confirmed",
    );
    assert.deepEqual(errors, []);
    console.log("PASS private customer flow and single receipt");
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
