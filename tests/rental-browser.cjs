const { chromium } = require("playwright-core"),
  assert = require("node:assert/strict"),
  fs = require("fs"),
  crypto = require("crypto");
const { spawn } = require("node:child_process");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const folder = fs.mkdtempSync(join(tmpdir(), "escape-browser-"));
const base = "http://127.0.0.1:3398";
const password = crypto.randomUUID(),
  email = "admin@escape.test";
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "dev", "-H", "127.0.0.1", "-p", "3398"],
  {
    env: {
      ...process.env,
      NODE_ENV: "development",
      SITE_URL: base,
      ESCAPE_LOCAL_DATA_DIR: join(folder, "db"),
      ESCAPE_DEV_PASSWORD: password,
      SUPABASE_URL: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      RESEND_API_KEY: "",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "ignore", "inherit"],
  },
);
let exited = false;
server.on("exit", () => (exited = true));
async function ready() {
  for (let tries = 0; tries < 80; tries++) {
    if (exited) throw Error("Isolated test server could not start");
    try {
      if ((await fetch(base + "/admin/login")).ok && !exited) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw Error("Test server timed out");
}
(async () => {
  await ready();
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_BIN || "/usr/bin/chromium",
  });
  const page = await browser.newPage({
    viewport: { width: 1440, height: 930 },
    reducedMotion: "reduce",
  });
  page.setDefaultTimeout(45000);
  const evidence = process.env.ESCAPE_QA_DIR;
  const capture = async (name) => {
    if (!evidence) return;
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 910 });
      await page.evaluate(async () => {
        window.scrollTo(0, 0);
        await document.fonts.ready;
        await Promise.all(
          [...document.images].map((img) => {
            img.loading = "eager";
            return img.decode().catch(() => {});
          }),
        );
      });
      await page.waitForTimeout(370);
      await page.screenshot({
        path: join(evidence, name + "-" + width + ".png"),
        fullPage: true,
        mask: [page.locator('input[aria-label="Private link"]')],
      });
    }
    await page.setViewportSize({ width: 1440, height: 930 });
    console.log("Captured", name);
  };
  const issues = [];
  if (evidence)
    page.on("console", (msg) => {
      if (msg.type() === "error")
        console.log("Browser error", msg.text().slice(0, 160));
    });
  page.on("pageerror", (e) => issues.push(e.message));
  try {
    const restricted = await page.request.post(base + "/api/rentals", {
      headers: { Origin: base },
      data: { action: "admin" },
    });
    assert.equal(restricted.status(), 401);
    const wrongOrigin = await page.request.post(base + "/api/admin", {
      headers: { Origin: "https://other.example" },
      data: { action: "login" },
    });
    assert.equal(wrongOrigin.status(), 403);
    await page.goto(base + "/admin", {
      timeout: 60000,
      waitUntil: "networkidle",
    });
    await page.locator(".login button.btn:enabled").waitFor();
    await page.getByLabel("Staff email").fill(email);
    await page.getByLabel("Password").fill(password);
    const login = page.waitForResponse(
      (r) => r.url().endsWith("/api/admin") && r.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Sign in" }).click();
    const loginResponse = await login;
    assert.equal(loginResponse.status(), 200);
    await page
      .getByText("ESCAPE CONTROL CENTRE", { exact: true })
      .waitFor({ timeout: 45000 });
    console.log("Admin login and redirect passed");
    const api = async (data) => {
      const r = await page.request.post(base + "/api/rentals", {
        headers: { Origin: base },
        data,
      });
      const v = await r.json();
      if (!r.ok()) throw Error(v.error);
      return v;
    };
    const s = await api({ action: "admin" }),
      cfg = s.config;
    const date = (days) =>
      new Date(Date.now() + 19800000 + days * 86400000)
        .toISOString()
        .slice(0, 10);
    Object.assign(cfg.settings, {
      opens: date(-1),
      closes: date(7),
      earliest: date(2),
      latestReturn: date(11),
      paused: false,
      manualFallback: true,
      gtaVerified: true,
      policiesApproved: true,
      deliveryEnabled: true,
    });
    cfg.areas = [
      { pin: "411001", locality: "Sample", distanceKm: 5, enabled: true },
    ];
    cfg.products[0].kit = "PS5,CONTROLLER,GTA6";
    cfg.inventory = ["PS5", "GTA6", "CONTROLLER", "CONTROLLER"].map(
      (kind, i) => ({
        kind,
        id: "unit" + i,
        supplier: "",
        authorised: true,
        condition: "",
        state: "Ready",
        blockStart: "",
        blockEnd: "",
      }),
    );
    Object.assign(cfg.addons[0], {
      enabled: true,
      approved: true,
      cost: 10000,
    });
    await api({
      action: "change",
      op: "configure",
      value: cfg,
      revision: s.revision,
    });
    await api({
      action: "change",
      op: "pause",
      value: true,
      revision: (await api({ action: "admin" })).revision,
    });
    const closed = await api({ action: "calendar", product: "PS5", days: 3 });
    assert.equal(closed.dates.length, 0);
    assert.match(closed.closed, /paused/);
    await api({
      action: "change",
      op: "configure",
      value: cfg,
      revision: (await api({ action: "admin" })).revision,
    });
    await page.reload();
    await page.getByText("ESCAPE CONTROL CENTRE", { exact: true }).waitFor();
    await page.screenshot({ path: folder + "/admin.png" });
    await page.goto(base + "/");
    await page.locator(".hero h1").waitFor();
    await page.waitForFunction(() =>
      document
        .querySelector(".clock")
        ?.innerText.toLowerCase()
        .includes("close"),
    );
    assert.equal(await page.locator(".plans,.calendar").count(), 0);
    await page.screenshot({ path: folder + "/home.png" });
    await capture("home");
    if (evidence) {
      await page.locator('[aria-label="Audio controls"]').click();
      await capture("audio");
      await page.locator('[aria-label="Audio controls"]').click();
      await page.setViewportSize({ width: 390, height: 910 });
      await page.locator('header [aria-label="Menu"]').click();
      await capture("navigation");
      await page.goto(base + "/offers", { waitUntil: "networkidle" });
      await capture("offers");
    }
    const fillCheckout = async () => {
      await page.goto(base + "/rent");
      await page
        .getByText("Slots available for 3 days", { exact: true })
        .waitFor();
      const next = async () => page.locator(".summary .btn").click();
      await next();
      await page.getByRole("button", { name: /3 days/ }).click();
      await capture("plans");
      await page.screenshot({ path: folder + "/plans.png" });
      await next();
      await page.locator('button[title^="' + date(2) + '"]').click();
      await page.getByRole("button", { name: /10:00 am/i }).click();
      await capture("schedule");
      await page.screenshot({ path: folder + "/schedule.png" });
      await next();
      await page.getByLabel(/Extra DualSense/).selectOption("1");
      await page.getByText("Request monitor", { exact: true }).click();
      await page.getByPlaceholder("Preferred titles").fill("Sports");
      await capture("addons");
      await next();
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
      await capture("details");
      await page.getByText("Review order", { exact: true }).click();
      await capture("review");
      await page.getByText("Continue to payment", { exact: true }).click();
      await capture("payment");
      for (const checkbox of await page.getByRole("checkbox").all())
        await checkbox.check();
    };
    await require("./automatic-browser.cjs")(page, base, fillCheckout);
    await fillCheckout();
    await page.getByText("Submit rental request", { exact: true }).click();
    await page.getByText("Rental request received", { exact: true }).waitFor();
    await page.getByText("Order timeline", { exact: true }).waitFor();
    await capture("confirmation");
    const state = await api({ action: "admin" });
    assert.equal(state.orders[0].extras, 75000);
    assert.equal(
      state.requests.filter((t) => t.order === state.orders[0].id).length,
      2,
    );
    await page.getByText(/Track Order ↗/).click();
    await page.getByText("Order timeline", { exact: true }).waitFor();
    await capture("tracking");
    const bad = await page.request.post(base + "/api/document", {
      headers: { Origin: base },
      data: { id: state.orders[0].id, token: "invalid", kind: "Quotation" },
    });
    assert.equal(bad.status(), 404);
    const data = await api({
      action: "orders",
      query: "Sample",
      status: "",
      date: "",
      offset: 0,
    });
    assert.equal(data.count, 1);
    const order = state.orders[0];
    const change = async (op, value) =>
      api({
        action: "change",
        id: order.id,
        revision: (await api({ action: "admin" })).revision,
        op,
        value,
      });
    await change("verify", "phone");
    await change("transition", { status: "Approved" });
    const payment = {
      type: "Rental",
      amount: 354900,
      method: "Cash",
      reference: "SAMPLE-42",
      evidence: "sample",
      verified: true,
    };
    await change("payment", payment);
    await change("invoice", {});
    for (const kind of ["Invoice", "Receipt", "Quotation"]) {
      const document = await page.request.post(base + "/api/document", {
        headers: { Origin: base },
        data: { id: order.id, kind },
      });
      assert.equal(document.status(), 200);
      assert.equal((await document.body()).subarray(0, 4).toString(), "%PDF");
    }
    console.log(
      "Invoice, receipt, quotation PDF and invalid document credential checks passed",
    );
    const duplicate = await change("payment", payment);
    assert.ok(duplicate.replayed);
    assert.equal((await api({ action: "admin" })).orders[0].payments.length, 1);
    await page.goto(base + "/admin#Orders");
    await page
      .getByRole("button", { name: order.id, exact: true })
      .first()
      .click();
    await page.getByText("Order details", { exact: true }).first().waitFor();
    console.log(
      "Admin search, order details, verified manual payment, duplicate replay passed",
    );
    console.log(
      "Full rental, two linked enquiries, 3 day controller, manual review, tracking passed",
    );
    await page.goto(base + "/feedback", { waitUntil: "networkidle" });
    await page.locator('input[name="rating"][value="4"]').check();
    await page.locator('select[name="area"]').selectOption("Website");
    await capture("feedback");
    await page.screenshot({ path: folder + "/feedback.png", fullPage: true });
    await page.getByLabel("Name", { exact: true }).fill("Test Visitor");
    await page
      .getByLabel("Email", { exact: true })
      .fill("visitor@example.test");
    await page
      .locator('textarea[name="details"]')
      .fill("Please show more equipment photos");
    await page.getByRole("button", { name: "Send feedback" }).click();
    const link = await page.getByLabel("Private link").inputValue();
    await page.goto(base + "/admin#Feedback");
    await page.getByText("Feedback · Test Visitor · New").waitFor();
    await page.getByLabel("Search feedback").fill("photos");
    await page.getByLabel("Rating", { exact: true }).selectOption("1");
    await page.getByText("No ratings in this selection").waitFor();
    await page.getByLabel("Rating", { exact: true }).selectOption("4");
    await page.getByText(/4.0\/5 average/).waitFor();
    await page.getByText("Feedback · Test Visitor · New").click();
    await capture("feedback-admin");
    await page.getByText(/4\/5 · Website/).waitFor();
    await page
      .getByLabel("Reply on private tracking page")
      .fill("Thanks for the suggestion");
    await page.getByRole("button", { name: "Update request" }).click();
    await page.getByText("Feedback · Test Visitor · Reviewing").waitFor();
    await page.goto(link);
    await page.getByText("Thanks for the suggestion").waitFor();
    await page.getByLabel("Follow-up message").fill("Please include close ups");
    await page.getByRole("button", { name: "Send follow-up" }).click();
    await page.getByText("Please include close ups").waitFor();
    assert.equal(
      (await api({ action: "admin" })).requests
        .find((r) => r.topic === "Feedback")
        .thread.at(-1).from,
      "Customer",
    );
    console.log(
      "Visitor feedback, staff queue, private reply and follow-up passed",
    );
    if (evidence) {
      for (const name of [
        "Orders",
        "Payments",
        "Inventory",
        "Owner",
        "Overview",
      ]) {
        await page.goto(base + "/admin#" + name, { waitUntil: "networkidle" });
        await page.locator("h2").filter({ hasText: name }).first().waitFor();
        await capture(name);
      }
    }
    for (const width of [320, 390, 768, 1366]) {
      await page.setViewportSize({ width, height: 850 });
      for (const path of [
        "/",
        "/rentals",
        "/offers",
        "/guide",
        "/track",
        "/contact",
        "/feedback",
        "/rent",
        "/admin",
      ]) {
        await page.goto(base + path);
        await page.locator(path === "/admin" ? ".desk" : "main").waitFor();
        if (path === "/rent") await page.locator("#stepHeading").waitFor();
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - innerWidth,
        );
        assert.equal(overflow, 0, path + " at " + width);
        if (width === 390 && path === "/feedback")
          await page.screenshot({
            path: folder + "/feedback-mobile.png",
            fullPage: true,
          });
        if (width === 390 && path === "/rent") {
          await page
            .getByText("Slots available for 3 days", { exact: true })
            .waitFor();
          await page.locator(".mobileTotal button").click();
          await page.screenshot({ path: folder + "/mobile-plan.png" });
        }
        if (width === 390 && path === "/")
          await page.waitForFunction(() =>
            document
              .querySelector(".clock")
              ?.innerText.toLowerCase()
              .includes("close"),
          );
        if (width === 390 && path === "/")
          await page.screenshot({ path: folder + "/mobile-home.png" });
      }
      console.log("Layout checks", width);
    }
    assert.deepEqual(issues, []);
  } finally {
    await browser.close();
  }
})()
  .catch((e) => {
    console.error(e.message.slice(0, 600));
    process.exitCode = 1;
  })
  .finally(() => server.kill("SIGTERM"));
