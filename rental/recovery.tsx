"use client";
import { useEffect } from "react";

// Fragments never reach the web server. Keep credentials out of query strings,
// browser storage and analytics. Only forward to the fixed same-origin login.
export function recoveryFragment(hash: string) {
  const p = new URLSearchParams(hash.slice(1));
  if (p.has("error_code") || p.get("error") === "access_denied") return { expired: true };
  // Supabase's default invitation link confirms the user before redirecting.
  // Access still requires a role assigned independently by the owner.
  if (p.get("type") === "invite")
    return p.get("access_token") ? { invite: true } : { expired: true };
  if (p.get("type") !== "recovery") return null;
  const tokenHash = p.get("token_hash");
  const access = p.get("access_token");
  if (tokenHash) return { tokenHash };
  if (access) return { access };
  return { expired: true };
}

export function RecoveryRedirect() {
  useEffect(() => {
    if (recoveryFragment(location.hash))
      location.replace("/admin/login" + location.hash);
  }, []);
  return null;
}
