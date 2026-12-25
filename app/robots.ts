import type { MetadataRoute } from "next";
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/track", "/api/"],
    },
    sitemap:
      (process.env.SITE_URL || "https://www.glodcore.in") + "/sitemap.xml",
  };
}
