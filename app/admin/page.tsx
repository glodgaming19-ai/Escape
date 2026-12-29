import { redirect } from "next/navigation";
import { staffMember } from "../../lib/admin";
import { Queue } from "../../rental/queue";
import { Centre } from "../../rental/centre";
export const dynamic = "force-dynamic";
export const metadata = {
  title: "Escape Control Centre",
  robots: { index: false, follow: false },
};
export default async function Page() {
  const staff = await staffMember();
  if (!staff) redirect("/admin/login");
  if (!["owner", "admin"].includes(staff.role))
    return <Queue role={staff.role} />;
  return <Centre signedIn owner={staff.role === "owner"} />;
}
