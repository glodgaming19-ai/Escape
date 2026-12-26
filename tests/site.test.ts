import { test } from "node:test";
import assert from "node:assert/strict";
import { siteOrigin } from "../lib/site";
import { defaults, shop } from "../rental/config";
import sitemap from "../app/sitemap";
import robots from "../app/robots";

test("public URLs share an origin and support a separate preview", () => {
  assert.equal(siteOrigin(""), "https://www.glodcore.in");
  assert.equal(siteOrigin("https://preview.example/"), "https://preview.example");
  assert.equal(siteOrigin("javascript:alert(1)"), "https://www.glodcore.in");
  assert.equal(siteOrigin("https://user:secret@example.org"), "https://www.glodcore.in");
  assert.equal(robots().sitemap, siteOrigin() + "/sitemap.xml");
  assert.ok(sitemap().every(({ url }) => new URL(url).origin === siteOrigin()));
});

test("new and saved launch settings use the new handle without overwriting custom handles", () => {
  const cfg = structuredClone(defaults);
  assert.equal(cfg.website.instagram, "escapearena.in");
  cfg.website.instagram = "itz._gg_";
  assert.equal(shop(cfg, Date.now()).website.instagram, "escapearena.in");
  assert.equal(cfg.website.instagram, "itz._gg_");
  cfg.website.instagram = "another.account";
  assert.equal(shop(cfg, Date.now()).website.instagram, "another.account");
});

import { reservationsReleased } from "../lib/deployment";
test("a public deployment does not implicitly release reservations", () => {
  const env = { NODE_ENV: "production", VERCEL_ENV: "production" } as const;
  assert.equal(reservationsReleased(env), false);
  assert.equal(reservationsReleased({...env, RENTAL_BOOKINGS_ENABLED: "false"}), false);
  assert.equal(reservationsReleased({...env, RENTAL_BOOKINGS_ENABLED: "true", VERCEL_ENV: "preview"}), false);
  assert.equal(reservationsReleased({...env, RENTAL_BOOKINGS_ENABLED: "true"}), true);
});
