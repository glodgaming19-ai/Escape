import { siteOrigin } from "../lib/site";
import type { Metadata } from "next";
import "@fontsource-variable/inter/wght.css";
import "@fontsource-variable/space-grotesk/wght.css";
import "@fontsource/barlow-condensed/latin-800-italic.css";
import "./rental.css";
export const metadata: Metadata = {
  metadataBase: new URL(siteOrigin()),
  title: {
    default: "Escape Gaming Arena — PS5 Rentals in Pune",
    template: "%s | Escape Gaming Arena",
  },
  description:
    "Rent a PlayStation 5 for one to seven days with free delivery and collection in eligible Pune locations.",
  openGraph: {
    title: "Escape Gaming Arena • PlayStation rentals in Pune",
    images: ["/rentals.webp"],
  },
  icons: { icon: "/escape-icon.png" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
