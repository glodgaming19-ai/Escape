import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";

const base = "https://escape-gaming-arena-git-escapearena-v21-glods-projects-cef76e0c.vercel.app";
const probe = await fetch(base, { redirect: "manual", signal: AbortSignal.timeout(20000) });
console.log("Vercel preview HTTP", probe.status);
if ([401, 403].includes(probe.status) || probe.headers.get("location")?.includes("vercel.com/login"))
  throw Error("Preview protected. Configure authorised automation access before retesting.");
if (!probe.ok) throw Error("Preview unavailable");
await probe.body?.cancel();

// Suppress response bodies, login links and cookies even on assertion failures.
try {
  const log = execFileSync(process.execPath, ["tests/rental-health.mjs", base], {stdio: "pipe"});
  console.log(log.toString());
} catch (error) {
  console.log(error.stdout?.toString());
  throw Error("Preview route or staff redirect check failed");
}
const browser = await chromium.launch({executablePath: process.env.CHROME_BIN});
try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({viewport: {width, height: 900}, reducedMotion: "reduce", serviceWorkers: "block"});
    await page.route("**/*", route => {
      const req = route.request();
      const safe = ["GET", "HEAD"].includes(req.method()) ||
        (req.method() === "POST" && req.url() === base + "/api/rentals" &&
          req.postDataJSON()?.action === "calendar");
      return safe && new URL(req.url()).origin === base ? route.continue() : route.abort();
    });
    let failed = false;
    page.on("pageerror", () => { failed = true; });
    for (const path of ["/", "/rent", "/feedback", "/track"]) {
      console.log("Checking", path, width);
      const response = await page.goto(base + path);
      if (response.status() !== 200) throw Error("Unexpected page status");
      await page.locator(path === "/rent" ? "#stepHeading" : "main").first().waitFor();
      await page.evaluate(() => document.fonts.ready.then(() => null));
      if (failed || await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
        throw Error("Client exception or layout overflow");
    }
    await page.close();
  }
} finally {
  await browser.close();
}
