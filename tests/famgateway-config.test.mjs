import { test } from "node:test";
import assert from "node:assert/strict";
import { famGatewayConfig } from "../lib/famgateway-config.ts";
import { rupeesToPaise } from "../lib/famgateway-protocol.ts";

const deployed = {
  FAMGATEWAY_API_KEY: " fake-key ",
  ESCAPE_UPI_ID: " Example@fam ",
  SITE_URL: " https://escape.example/ ",
};

test("FamGateway config reports missing settings and defaults to live payments disabled", () => {
  assert.equal(famGatewayConfig({}).configured, false);
  assert.equal(
    famGatewayConfig({ ...deployed, FAMGATEWAY_API_KEY: " " }).configured,
    false,
  );
  assert.equal(
    famGatewayConfig({ ...deployed, ESCAPE_UPI_ID: "" }).configured,
    false,
  );
  assert.equal(
    famGatewayConfig({ ...deployed, ESCAPE_UPI_ID: "invalid" }).configured,
    false,
  );
  assert.equal(
    famGatewayConfig({ ...deployed, SITE_URL: "http://localhost:3000" })
      .configured,
    false,
  );
  assert.equal(
    famGatewayConfig({ ...deployed, SITE_URL: "https://escape.example/book" })
      .configured,
    false,
  );
  const config = famGatewayConfig(deployed);
  assert.equal(config.configured, true);
  assert.equal(config.liveEnabled, false);
  assert.equal(config.recipient, "example@fam");
});

test("explicit live opt-in uses a canonical callback and preserves ₹1 as 100 paise", () => {
  const config = famGatewayConfig({
    ...deployed,
    FAMGATEWAY_LIVE_ENABLED: "true",
  });
  assert.equal(config.liveEnabled, true);
  assert.equal(
    config.callbackUrl,
    "https://escape.example/api/famgateway/webhook",
  );
  assert.equal(rupeesToPaise("1.00"), 100);
});
