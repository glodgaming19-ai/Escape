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
              image: "https://www.glodcore.in" + p.images.split(",")[0],
              offers: p.plans.map((plan, i) => ({
                "@type": "Offer",
                name: plan.name,
                price: plan.price / 100,
                priceCurrency: "INR",
                url:
                  "https://www.glodcore.in/rent?product=" +
                  p.id +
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
