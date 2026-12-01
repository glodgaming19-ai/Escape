import { ExtensionPayment } from "../../components/extension-payment";
import { Shell } from "../../components/public";
import { content } from "../../lib/db";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Extend your session",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const data = await content();
  return (
    <Shell data={data}>
      <section className="wrap section">
        <h1>Extend your gaming session</h1>
        <ExtensionPayment />
      </section>
    </Shell>
  );
}
