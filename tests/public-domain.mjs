if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") await import("./launch-hosts.mjs");
import { setTimeout as delay } from "node:timers/promises";
const base = "https://www.glodcore.in";
const release = ["main","website-preview"].includes(process.env.GITHUB_REF_NAME);
let stage;
async function page(path) {
  stage = path;
  const r = await fetch(base + path, {redirect:"manual",signal:AbortSignal.timeout(15000)});
  stage += " HTTP " + r.status;
  if (path === "/admin" && [302,303,307,308].includes(r.status) &&
      new URL(r.headers.get("location"),base).href === base + "/admin/login") return "";
  if (r.status !== 200) throw Error();
  const html = await r.text();
  if (path === "/admin") {
    if (!/url=\/admin\/login/.test(html) || /class="desk|ESCAPE CONTROL CENTRE/.test(html)) throw Error();
  } else if (!/Escape/i.test(html) || /__next_error__|NEXT_HTTP_ERROR_FALLBACK/.test(html)) throw Error();
  return html;
}
for(let i=0;i<(release?20:1);i++){
  try {
    const home = await page("/");
    const current = home.includes('data-release="v21-public"');
    if (release && !current) {stage="awaiting V2.1";throw Error();}
    console.log("::notice::Public homepage HTTP 200 " + (current?"V2.1":"earlier version") + (home.includes("Doorstep rentals")?" rental catalogue":""));
    for (const path of ["/rentals","/plans","/guide","/offers","/addons","/contact","/policies","/track"]) await page(path);
    if(current){
      if (release && !(await page("/admin/login")).includes('data-mail="smtp-v1"')) {stage="awaiting recovery deployment";throw Error();}
      for(const path of ["/admin/login","/admin","/faq","/confirmation","/payment","/feedback"]) await page(path);
      const rental = await page("/rent");
      if (!rental.includes('data-booking="paused"')) {
        if (!rental.includes('id="stepHeading"') || !rental.includes('automatic\\":true') ||
            !rental.includes('gtaVerified\\":true') || !rental.includes('manualFallback\\":false')) throw Error();
        console.log("::notice::Public automatic checkout available");
      } else console.log("::notice::Public checkout paused");
    }
    console.log(current ? "::notice::Public routes, booking state and staff redirect passed" : "::notice::Existing catalogue baseline passed");
    process.exit(0);
  } catch {
    if (!release || i===19) { console.log("::error::Public check failed at "+stage);process.exit(1); }
    await delay(15000);
  }
}
