import { admin } from "../../lib/admin";
import { content } from "../../lib/db";
import { Dashboard } from "../../components/admin";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Arena administration",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const user = await admin();
  const data = user ? await content() : null;
  return (
    <Dashboard
      signedIn={!!user}
      initial={
        data
          ? {
              settings: data.settings,
              offers: data.offers,
              events: data.events,
              faq: data.faq,
            }
          : null
      }
    />
  );
}
