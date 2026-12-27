import { randomBytes, randomInt } from "node:crypto";
import { z } from "zod";
import { db } from "../lib/db";
import { hash } from "./engine";
import { sendCheckoutCode } from "./mail";

const mailbox = z.string().trim().email().max(200).toLowerCase();
const key = (email: string) => hash("rental-email:" + email);
const digest = (email: string, nonce: string, code: string) =>
  hash(JSON.stringify(["rental-mail-v1", email, nonce, code]));

export async function requestCheckoutCode(input: unknown) {
  const email = mailbox.parse(input);
  const nonce = randomBytes(32).toString("hex");
  const code = String(randomInt(100000, 1000000));
  const client = db();
  const limit = await client.rpc("consume_limit", {
    p_key: key(email),
    p_max: 4,
  });
  if (limit.data !== true)
    return {
      error: "Wait ten minutes before requesting another code.",
      status: 429,
    };
  const challenge = await client.rpc("arena_customer_challenge", {
    p_email_key: key(email),
    p_digest: digest(email, nonce, code),
  });
  if (challenge.error)
    return { error: "Email verification is unavailable.", status: 503 };
  if (!challenge.data)
    return {
      error: "Wait one minute before requesting another code.",
      status: 429,
    };
  const sent = await sendCheckoutCode(email, code, nonce);
  if (!sent.ok)
    return {
      error: "Unable to send a verification code. Try later or contact Escape.",
      status: sent.status,
    };
  return { nonce, status: 200 };
}

// Consume the existing single-use database challenge. The session secret is
// discarded immediately. This proof never grants a portal or staff login.
export async function verifyCheckoutEmail(email: string, input: unknown) {
  const proof = z
    .object({
      nonce: z.string().regex(/^[a-f0-9]{64}$/),
      code: z.string().regex(/^\d{6}$/),
    })
    .safeParse(input);
  if (!proof.success) return false;
  const result = await db().rpc("arena_customer_verify", {
    p_email_key: key(email),
    p_email: email,
    p_digest: digest(email, proof.data.nonce, proof.data.code),
    p_session: hash(randomBytes(32).toString("hex")),
  });
  return !result.error && !!result.data;
}
