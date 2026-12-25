import { policyPaths } from "../rental/catalog";
export default function sitemap() {
  return [
    "",
    "rentals",
    "plans",
    "addons",
    "offers",
    "guide",
    "contact",
    "policies",
    ...policyPaths,
  ].map((p) => ({
    url: (process.env.SITE_URL || "https://www.glodcore.in") + "/" + p,
  }));
}
