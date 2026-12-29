// Never forward Auth error messages, addresses, tokens or SMTP responses.
export function recoveryFailure(error: { status?: number; code?: string }) {
  const { code, status } = error;
  if (
    status === 429 ||
    code === "over_email_send_rate_limit" ||
    code === "over_request_rate_limit"
  )
    return {
      status: 429,
      reason: "auth_rate_limit",
      error:
        "Too many reset requests. Check your inbox. If nothing arrives, wait up to an hour before requesting one new email.",
    };
  if (
    code === "email_address_not_authorized" ||
    code === "email_provider_disabled"
  )
    return {
      status: 503,
      reason: code,
      error:
        "The authentication email service is restricted. Ask the site operator to check Supabase SMTP settings.",
    };
  if (code === "captcha_failed")
    return {
      status: 503,
      reason: code,
      error:
        "Verification failed. Ask the site operator to check the Supabase CAPTCHA settings.",
    };
  // Preserve the same public response for account-specific outcomes.
  if (
    ["user_not_found", "user_banned", "email_not_confirmed"].includes(
      code || "",
    )
  )
    return null;
  return {
    status: 503,
    reason:
      status && status >= 500 ? "auth_send_failed" : "auth_request_failed",
    error:
      "Unable to request the email. Try later or ask the site operator to check Supabase Auth logs.",
  };
}
