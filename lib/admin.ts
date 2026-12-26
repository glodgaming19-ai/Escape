import { cookies } from "next/headers";
import { db, configured, localMode } from "./db";
import { localUser } from "./local-data";
import { createClient } from "@supabase/supabase-js";
export const sessionCookie = "escape_admin";
export function authClient() {
  return createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_ANON_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: (input, init) =>
          fetch(input, { ...init, signal: AbortSignal.timeout(10000) }),
      },
    },
  );
}
export async function roleOf(id: string) {
  const client = db();
  const result = await client.rpc("rental_role", { person: id });
  if (["PGRST202", "42883"].includes(result.error?.code || "")) {
    const { data } = await client
      .from("profiles")
      .select("role")
      .eq("id", id)
      .maybeSingle();
    return data?.role === "admin" ? "admin" : null;
  }
  return ["admin", "owner", "support", "delivery", "finance"].includes(
    result.data,
  )
    ? String(result.data)
    : null;
}
export async function staffMember() {
  if (!configured()) return null;
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token) return null;
  if (localMode()) {
    const user = await localUser(token);
    return user ? { id: user.id, role: "owner" } : null;
  }
  const client = db();
  const { data } = await client.auth.getUser(token);
  if (!data.user?.email_confirmed_at) return null;
  if (data.user.factors?.some((f) => f.status === "verified")) {
    // getUser above authenticates this exact token against Supabase.
    const claims = JSON.parse(
      Buffer.from(token.split(".")[1], "base64url").toString(),
    );
    if (claims.aal !== "aal2") return null;
  }
  const role = await roleOf(data.user.id);
  return role ? { id: data.user.id, role } : null;
}
export async function admin() {
  const user = await staffMember();
  return user && ["owner", "admin"].includes(user.role) ? user : null;
}
