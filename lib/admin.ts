import { cookies } from "next/headers";
import { db, configured, localMode } from "./db";
import { localUser } from "./local-data";
import { createClient } from "@supabase/supabase-js";
export const sessionCookie = "escape_admin";
export function authClient() {
  return createClient(
    process.env.SUPABASE_URL!,
    process.env.SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );
}
export async function admin() {
  if (!configured()) return null;
  const token = (await cookies()).get(sessionCookie)?.value;
  if (!token) return null;
  if (localMode()) return localUser(token);
  const client = db();
  const { data } = await client.auth.getUser(token);
  if (!data.user) return null;
  const { data: profile } = await client
    .from("profiles")
    .select("id")
    .eq("id", data.user.id)
    .eq("role", "admin")
    .maybeSingle();
  return profile ? data.user : null;
}
