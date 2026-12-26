import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

export async function checkRoutes(base, headers = {}, progress = () => {}) {
  assert.ok(base.protocol === "https:" || base.hostname === "127.0.0.1");
  for (const route of [
    "/",
    "/rent",
    "/plans",
    "/faq",
    "/confirmation",
    "/payment",
    "/track",
    "/admin/login",
    "/admin",
  ]) {
    progress(route);
    const res = await fetch(new URL(route, base), {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
    });
    if (route === "/admin") {
      // Next.js may have streamed the loading shell before redirecting.
      if (res.status === 200) {
        const shell = await res.text();
        assert.match(
          shell,
          /<meta[^>]*http-equiv="refresh"[^>]*content="\d+;url=\/admin\/login"/,
        );
        assert.doesNotMatch(shell, /class="desk|ESCAPE CONTROL CENTRE/);
        console.log(route, res.status, "streamed redirect to login");
        continue;
      }
      assert.ok(
        [302, 303, 307, 308].includes(res.status),
        "Admin route exposed or unavailable",
      );
      assert.equal(
        new URL(res.headers.get("location"), base).pathname,
        "/admin/login",
      );
    } else {
      assert.equal(res.status, 200, route);
      const html = await res.text();
      assert.match(html, /Escape/i);
      assert.doesNotMatch(
        html,
        /NEXT_HTTP_ERROR_FALLBACK|NEXT_REDIRECT|__next_error__/,
      );
      if (route === "/admin/login") assert.match(html, /Staff email/);
    }
    console.log(route, res.status);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await checkRoutes(new URL(process.argv[2] || "http://127.0.0.1:3399"));
}
