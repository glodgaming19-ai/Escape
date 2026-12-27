import type { NextConfig } from "next";
const pdfAssets = [
  "./public/escape-ticket-logo.png",
  "./public/document-fonts/*.ttf",
];
const config: NextConfig = {
  poweredByHeader: false,
  devIndicators: false,
  outputFileTracingIncludes: {
    "/api/document": pdfAssets,
    "/api/rentals": pdfAssets,
    "/api/famgateway/webhook": pdfAssets,
  },
  // Start checkout on the same origin as the provider return page. Never
  // redirect webhook calls or private tracking links.
  async redirects() {
    return [
      {
        source: "/rent",
        has: [{ type: "host", value: "escape[.]glodcore[.]in" }],
        destination: "https://www.glodcore.in/rent",
        permanent: false,
      },
    ];
  },
  serverExternalPackages: ["@electric-sql/pglite"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'" +
              (process.env.NODE_ENV === "development"
                ? " 'unsafe-eval'; connect-src 'self' ws:"
                : "; connect-src 'self'"),
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
};
export default config;
