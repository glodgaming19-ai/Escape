const assert = require("node:assert/strict");

// Isolated development fixture only. Browser interception never touches a
// merchant endpoint or sends a code. The real calendar supplies the quote.
module.exports = async function automatic(page, base, fill) {
  assert.equal(base, "http://127.0.0.1:3398");
  const route = base + "/api/rentals";
  const checkout = "https://famgateway.in/pay.php?order_id=fg_SAMPLE001";
  const id = "ESC-TEST-12345678";
  let order,
    paid = false,
    delayed = true,
    calls = 0;
  await page.route(route, async (r) => {
    const data = r.request().postDataJSON();
    switch (data.action) {
      case "calendar": {
        const response = await r.fetch();
        return r.fulfill({
          json: { ...(await response.json()), automatic: true },
        });
      }
      case "checkoutCode":
        return r.fulfill({ json: { nonce: "fixture" } });
      case "order":
        order = data;
        calls++;
        return r.fulfill({ json: { id, token: "synthetic" } });
      case "track":
        return r.fulfill({
          json: {
            id,
            title: "PS5 + GTA VI Rental Bundle",
            items: [],
            additionalTitles: [],
            plan: "Test",
            days: 3,
            start: order.start,
            end: order.start + 3 * 86400000,
            history: [],
            requests: [],
            status: paid ? "Confirmed" : "Pending Approval",
            base: 279900,
            discount: 0,
            deposit: 0,
            games: 0,
            extras: 75000,
            payments: paid
              ? [
                  {
                    type: "Rental",
                    amount: 354900,
                    verified: true,
                    at: Date.now(),
                  },
                ]
              : [],
            gateway: {
              state: paid ? "paid" : "pending",
              amount: 354900,
              deadline: Date.now() + 300000,
            },
          },
        });
      case "verifyPayment":
        if (delayed)
          return r.fulfill({
            status: 503,
            json: { error: "Verification delayed." },
          });
        return r.fulfill({
          json: {
            state: paid ? "paid" : "pending",
            serverTime: Date.now(),
            deadline: Date.now() + 300000,
            intent:
              "upi://pay?pa=fixture@invalid&am=3549&cu=INR&tr=fg_SAMPLE001",
            checkout,
          },
        });
      default:
        return r.continue();
    }
  });
  await fill();
  await page.getByText("Send email code", { exact: true }).click();
  await page.getByLabel(/Email code ·/).fill("123456");
  await page.getByRole("button", { name: /Reserve & pay/ }).click();
  await page.getByText("Verification delayed.", { exact: true }).waitFor();
  delayed = false;
  await page
    .locator('img[alt="UPI payment QR for this rental"][src^="data:image/png"]')
    .waitFor();
  assert.equal(
    await page.getByText("Open FamGateway checkout").getAttribute("href"),
    checkout,
  );
  assert.equal(order.paymentMode, "automatic");
  assert.equal(order.expected, 354900);
  assert.deepEqual(order.emailProof, { nonce: "fixture", code: "123456" });
  assert.equal(calls, 1);
  paid = true;
  await page.getByText("Recheck payment").click();
  await page.getByRole("heading", { name: "Confirmed", exact: true }).waitFor();
  assert.equal(await page.locator(".upiBox").count(), 0);
  await page.unroute(route);
  await page.evaluate(() => sessionStorage.clear());
  console.log(
    "Automatic checkout fixture passed: email, quote, transient failure, QR, hosted URL and confirmed tracking",
  );
};
