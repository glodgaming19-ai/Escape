import { Home } from "../components/public";
import { content } from "../lib/db";
export const dynamic = "force-dynamic";
export default async function Page() {
  return <Home data={await content()} />;
}
