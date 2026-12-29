import { checkRecovery } from "./recovery-browser.mjs";
import { chromium } from "playwright-core";
import { checkRoutes } from "./rental-health.mjs";

const publicSite = process.argv[2] === "--public";
const base = publicSite ? "https://www.glodcore.in" : "https://escape-gaming-arena-git-escapearena-v21-glods-projects-cef76e0c.vercel.app";
const token = !publicSite && process.env.ESCAPE_PREVIEW_ACCESS;
delete process.env.ESCAPE_PREVIEW_ACCESS;
const headers = token ? { "x-vercel-protection-bypass": token } : {};
let stage = "preview connection";
try {
  const probe = await fetch(base, { headers, redirect: "manual", signal: AbortSignal.timeout(20000) });
  stage = "preview HTTP " + probe.status;
  const location = probe.headers.get("location");
  if (location) {
    const target = new URL(location, base);
    // Classify without disclosing signed return URLs, tokens or query strings.
    if (["vercel.com", "www.vercel.com"].includes(target.hostname)) {
      stage += /^\/(sso-api|login|sso)(\/|$)/.test(target.pathname)
        ? " (Vercel authentication redirect)"
        : " (Vercel dashboard redirect)";
    } else if (target.origin === base) stage += " (same-site redirect)";
    else if (target.hostname === "www.glodcore.in") stage += " (production redirect)";
    else stage += " (other external redirect)";
  } else if ([401, 403].includes(probe.status)) stage += " (access restricted)";
  if (!probe.ok) throw Error();
  await probe.body?.cancel();
  await checkRoutes(new URL(base), headers, path => { stage = "route " + path; });
  stage = "Chrome startup";
  await inspect();
  console.log("::notice::Hosted HTTP, staff redirect and mobile and desktop checks passed");
} catch {
  // Never print exception details, response bodies, login links or cookies.
  console.log("::error::Hosted check failed at " + stage);
  process.exitCode = 1;
}

async function inspect() {
  const browser = await chromium.launch({executablePath: process.env.CHROME_BIN});
  try {
    for (const width of [390, 1440]) {
      const page = await browser.newPage({viewport: {width, height: 900}, reducedMotion: "reduce", serviceWorkers: "block"});
      await page.route("**/*", async route => {
        const req = route.request();
        const safe = ["GET", "HEAD"].includes(req.method()) ||
          (req.method() === "POST" && req.url() === base + "/api/rentals" &&
            req.postDataJSON()?.action === "calendar");
        if (!safe || new URL(req.url()).origin !== base) return route.abort();
        if (!token) return route.continue();
        // Never forward the automation credential to redirect targets.
        try {
          const response = await route.fetch({ headers, maxRedirects: 0 });
          return await route.fulfill({ response });
        } catch {
          return route.abort();
        }
      });
      let failed = false;
      page.on("pageerror", () => { failed = true; });
      for (const path of ["/", "/rent", "/feedback", "/track"]) {
        stage = "Chrome " + path + " width " + width;
        const response = await page.goto(base + path);
        if (response.status() !== 200) throw Error("Unexpected page status");
        await page.locator(path === "/rent" ? '[data-booking="paused"], #stepHeading' : "main").first().waitFor();
        await page.evaluate(() => document.fonts.ready.then(() => null));
        if (failed || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
          throw Error("Client exception or layout overflow");
      }
      if (publicSite) {
        stage = "Recovery links and expired link width " + width;
        await checkRecovery(page, base);
        if (failed) throw Error();
        console.log("::notice::Production staff recovery forms and URL cleanup passed at width " + width);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
