import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "./db";
export const portalCookie = "escape_customer";
export const portalSecret = () => {
  const key = process.env.ESCAPE_PORTAL_SECRET?.trim();
  return key && key.length >= 32 ? key : null;
};
export const portalSender = () =>
  process.env.ESCAPE_PORTAL_EMAIL_FROM?.trim() ||
  process.env.TICKET_EMAIL_FROM?.trim();
export const portalEnabled = () =>
  Boolean(
    portalSecret() && portalSender() && process.env.RESEND_API_KEY?.trim(),
  );
export const emailKey = (email: string, key: string) =>
  createHmac("sha256", key)
    .update("email:" + email)
    .digest("hex");
export const codeDigest = (email: string, code: string, key: string) =>
  createHmac("sha256", key)
    .update("code:" + email + ":" + code)
    .digest("hex");
export const newCode = () => String(randomInt(100000, 1000000));
export const newSession = () => randomBytes(32).toString("hex");
export const sessionDigest = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export async function customerSession(req: NextRequest) {
  const token = req.cookies.get(portalCookie)?.value;
  if (!portalEnabled() || !token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const { data } = await db()
    .from("arena_customer_sessions")
    .select("email,expires_at")
    .eq("token_digest", sessionDigest(token))
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  return data;
}

export async function sendVerificationEmail(address: string, code: string) {
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + process.env.RESEND_API_KEY?.trim(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: portalSender(),
      to: [address],
      subject: "Your Escape booking access code",
      text:
        "Your Escape booking access code is " +
        code +
        ". It expires in 10 minutes and can be used once. If you did not request this code, you can ignore this email.",
    }),
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw new Error("Email verification delivery failed");
}
