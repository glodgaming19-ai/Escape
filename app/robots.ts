import { siteOrigin } from "../lib/site";
import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/track", "/payment", "/confirmation", "/api/"],
    },
    sitemap: siteOrigin() + "/sitemap.xml",
  };
}
