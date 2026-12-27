// Read-only hosting checks. Do not send credentials, payment requests or
// webhook events. Never follow merchant URL redirects or log response bodies.
for (const host of ["www.glodcore.in", "escape.glodcore.in"]) {
  const base = "https://" + host;
  for (const path of ["/api/famgateway/webhook", "/admin/login", "/rent"]) {
    const method = path.startsWith("/api") ? "OPTIONS" : "GET";
    try {
      const r = await fetch(base + path, {method, redirect:"manual", signal:AbortSignal.timeout(12000)});
      const content = path.startsWith("/api") ? "" : await r.text();
      const info = method === "OPTIONS" ? "POST advertised " + !!r.headers.get("allow")?.includes("POST") :
        path === "/admin/login" ? "current staff page " + content.includes('data-mail="smtp-v1"') :
        "paused " + content.includes('data-booking="paused"') + ", GTA flag " +
        (content.includes('gtaVerified\\":true') ? "on" : content.includes('gtaVerified\\":false') ? "off" : "unknown");
      console.log("::notice::" + host + path + " " + method + " HTTP " + r.status + " " + info);
    } catch {
      console.log("::warning::No response for " + host + path);
    }
  }
}
try {
  const response = await fetch("https://famgateway.in/docs.txt", {redirect:"manual", signal:AbortSignal.timeout(12000)});
  const docs = await response.text();
  console.log("::notice::FamGateway public docs HTTP " + response.status +
    " create-order " + docs.includes("create-order") + " verify-order.php " +
    docs.includes("verify-order.php") + " pay.php " + docs.includes("pay.php"));
} catch {
  console.log("::warning::FamGateway public documentation unavailable from hosted runner");
}

// Next may stream a not-found page with HTTP 200. Check the denial itself.
const check = await fetch("https://www.glodcore.in/admin/gateway-check", {
  redirect: "manual", signal: AbortSignal.timeout(15000)
});
const html = await check.text();
if (!(check.status === 404 || (check.status === 200 && html.includes("NEXT_HTTP_ERROR_FALLBACK;404"))) ||
    /Creation checks|Deployment cutoff UTC|Create one live|Open FamGateway|Gateway order |pay\.php\?order_id=/i.test(html)) {
  throw Error("Owner diagnostic denial could not be confirmed");
}
console.log("::notice::Owner diagnostic denied signed out, no checkout or order. Route metadata present " +
  html.includes("Owner payment check"));
