import type { MetadataRoute } from "next";
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    "",
    "/gaming",
    "/pricing",
    "/offers",
    "/events",
    "/contact",
    "/policies",
  ].map((path) => ({
    url: (process.env.SITE_URL || "http://localhost:3000") + path,
  }));
}
