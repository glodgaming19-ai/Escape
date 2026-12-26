import { siteOrigin } from "../lib/site";
import { policyPaths } from "../rental/catalog";
export default function sitemap() {
  return [
    "",
    "rentals",
    "plans",
    "addons",
    "offers",
    "guide",
    "faq",
    "contact",
    "feedback",
    "policies",
    ...policyPaths,
  ].map((p) => ({
    url: siteOrigin() + "/" + p,
  }));
}
