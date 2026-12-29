import { redirect } from "next/navigation";
import { staffMember } from "../../../lib/admin";
import { Centre } from "../../../rental/centre";
export const metadata = {
  title: "Staff sign in",
  robots: { index: false, follow: false },
};
export default async function Login() {
  if (await staffMember()) redirect("/admin");
  return <Centre signedIn={false} />;
}
