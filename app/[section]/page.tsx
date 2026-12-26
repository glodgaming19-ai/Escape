import { permanentRedirect, notFound } from "next/navigation";
import { storefront } from "../../rental/store";
import { Store } from "../../rental/shop";
import { policyNames, policyPaths } from "../../rental/catalog";
export const dynamic = "force-dynamic";
const titles: Record<string, string> = {
  rentals: "Rentals",
  plans: "Rental Plans",
  offers: "Offers",
  addons: "Add-ons",
  faq: "Frequently asked questions",
  confirmation: "Rental request",
  payment: "Payment status",
  guide: "How It Works",
  track: "Track Order",
  feedback: "Share feedback",
  contact: "Contact",
  policies: "Rental policies",
  rent: "Rent a console",
  ...Object.fromEntries(policyPaths.map((p, i) => [p, policyNames[i]])),
};
type Props = { params: Promise<{ section: string }> };
export async function generateMetadata({ params }: Props) {
  const { section } = await params;
  return {
    title: Object.hasOwn(titles, section) ? titles[section] : "Escape",
    alternates: { canonical: "/" + section },
    description: Object.hasOwn(titles, section)
      ? titles[section] +
        " for Escape Gaming Arena console rentals in Pune. Check dates, eligible delivery areas and rental terms."
      : undefined,
    robots: ["rent", "track", "payment", "confirmation"].includes(section)
      ? { index: false, follow: false }
      : undefined,
  };
}
export default async function Page({ params }: Props) {
  const { section } = await params;
  const routes: Record<string, string> = {
    gaming: "/rentals",
    pricing: "/plans",
    events: "/offers",
    giveaway: "/offers",
    book: "/rent",
    booking: "/rent",
    "how-it-works": "/guide",
    "add-ons": "/addons",
  };
  if (Object.hasOwn(routes, section)) permanentRedirect(routes[section]);
  if (!Object.hasOwn(titles, section)) notFound();
  return <Store data={await storefront()} page={section} />;
}
