import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/api/arena": [
      "./public/escape-ticket-logo.png",
      "./public/ticket-art/*.jpg",
      "./public/document-fonts/*.ttf",
    ],
    "/api/admin": [
      "./public/escape-ticket-logo.png",
      "./public/ticket-art/*.jpg",
      "./public/document-fonts/*.ttf",
    ],
  },
  serverExternalPackages: ["@electric-sql/pglite"],
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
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
