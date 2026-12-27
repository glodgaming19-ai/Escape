import assert from "node:assert/strict";
// Never attempt a booking on a real host.
const base = "http://127.0.0.1:3399";
for (const route of ["/", "/plans", "/rent", "/offers", "/rentals", "/feedback", "/faq"]) {
  const html = await (await fetch(base + route)).text();
  assert.match(html, /data-release="v21-public"/);
  assert.doesNotMatch(html, /href="\/rent[?"]|id="stepHeading"|__next_error__/);
  if (route === "/rent") assert.match(html, /data-booking="paused"/);
}
for (const action of ["checkoutCode", "order", "calendar", "admin", "orders", "testEmail"]) {
  const response = await fetch(base + "/api/rentals", {
    method: "POST", headers: { Origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({ action, paymentMode: "manual" }),
  });
  const paused = ["checkoutCode", "order", "calendar"].includes(action);
  assert.equal(response.status, paused ? 503 : 401);
  if (paused) assert.match((await response.json()).error, /Reservations are paused/);
}
console.log("Catalogue, checkout pause and staff denial verified.");
