import { PageMotion } from "../components/page-motion";
import type { Metadata } from "next";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/space-grotesk/wght.css";
import "./style.css";
import "./premium.css";
import "./brand.css";
function metadataOrigin() {
  try {
    const site = new URL(process.env.SITE_URL ?? "");
    if (site.protocol === "http:" || site.protocol === "https:")
      return new URL(site.origin);
  } catch {}
  return new URL("http://localhost:3000");
}
export const metadata: Metadata = {
  metadataBase: metadataOrigin(),
  title: {
    default: "Escape Gaming Arena — PS5 & GTA VI Gaming in Pune",
    template: "%s | Escape Gaming Arena",
  },
  description:
    "Experience GTA VI on PS5 starting at ₹50. Book gaming sessions and explore Christmas festival offers at Escape Gaming Arena, Pune.",
  openGraph: {
    title: "Escape Gaming Arena — Enter. Play. Escape.",
    images: ["/hero.webp"],
  },
  icons: { icon: "/escape-icon.png" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        {children}
        <PageMotion />
      </body>
    </html>
  );
}
