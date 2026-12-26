export const productionSite = "https://www.glodcore.in";
export const instagramHandle = "escapearena.in";

export function siteOrigin(value = process.env.SITE_URL) {
  try {
    const url = new URL(value || productionSite);
    if (url.username || url.password) return productionSite;
    if (url.protocol === "https:" ||
        (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
      return url.origin;
  } catch {
    // An unset or invalid deployment URL must not break metadata generation.
  }
  return productionSite;
}

// Old rental settings can outlive a deployment. Preserve deliberate overrides.
export function currentInstagram(value?: string) {
  return !value || value.toLowerCase() === "itz._gg_" ? instagramHandle : value;
}
