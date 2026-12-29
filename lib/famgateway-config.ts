const vpa = /^[a-z0-9][a-z0-9._-]{1,100}@[a-z0-9][a-z0-9.-]{1,40}$/i;

export function famGatewayConfig(env: NodeJS.ProcessEnv = process.env) {
  const apiKey = env.FAMGATEWAY_API_KEY?.trim() || "";
  const recipient = env.ESCAPE_UPI_ID?.trim().toLowerCase() || "";
  const site = env.SITE_URL?.trim() || "";
  let origin: string | null = null;
  try {
    const url = new URL(site);
    if (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      url.pathname === "/" &&
      !url.search &&
      !url.hash
    )
      origin = url.origin;
  } catch {}
  const receivingIdValid = vpa.test(recipient);
  return {
    apiKey,
    recipient,
    receivingIdValid,
    origin,
    callbackUrl: origin
      ? new URL("/api/famgateway/webhook", origin).href
      : null,
    configured: Boolean(apiKey && receivingIdValid && origin),
    liveEnabled: env.FAMGATEWAY_LIVE_ENABLED?.trim() === "true",
  };
}
