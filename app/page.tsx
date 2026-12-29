import { RecoveryRedirect } from "../rental/recovery";
import { siteOrigin } from "../lib/site";
import { storefront } from "../rental/store";
import { Store } from "../rental/shop";
import { money } from "../rental/catalog";
import { cache } from "react";
export const dynamic = "force-dynamic";
const getShop = cache(storefront);
export async function generateMetadata() {
  const data = await getShop(),
    p = data.products[0];
  return {
    alternates: { canonical: siteOrigin() },
    title: {
      absolute:
        "Escape Gaming Arena — " +
        (p
          ? p.id + " Rentals from " + money(p.plans[0].price)
          : "Console Rentals") +
        " in Pune",
    },
  };
}
export default async function Home() {
  const data = await getShop();
  return (
    <>
      <RecoveryRedirect />
      {data.products.map((p) => (
        <script
          key={p.id}
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Product",
              name: p.name,
              description: p.description,
              image: new URL(p.images.split(",")[0], siteOrigin()).href,
              offers: p.plans.map((plan, i) => ({
                "@type": "Offer",
                name: plan.name,
                price: plan.price / 100,
                priceCurrency: "INR",
                url:
                  siteOrigin() + "/rent?product=" +
                  encodeURIComponent(p.id) +
                  "&days=" +
                  (i + 1),
                businessFunction: "http://purl.org/goodrelations/v1#LeaseOut",
              })),
            }).replace(/</g, "\\u003c"),
          }}
        />
      ))}
      <Store data={data} page="home" />
    </>
  );
}
