import { admin } from "../../lib/admin";
import { Centre } from "../../rental/centre";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Escape Control Centre",
  robots: { index: false, follow: false },
};
export default async function Page() {
  return <Centre signedIn={!!(await admin())} />;
}
