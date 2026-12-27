import assert from "node:assert/strict";

// Synthetic fragments only. No emails, login requests or password changes.
export async function checkRecovery(page, base) {
  const login = base + "/admin/login";
  for (const link of [
    base + "/#type=recovery&access_token=example.test.only&refresh_token=ignored",
    login + "#type=recovery&token_hash=" + "a".repeat(64),
  ]) {
    await page.goto(link);
    await page.getByRole("heading",{name:"Set a new password"}).waitFor({timeout: 12000});
    assert.equal(page.url(),login);
    assert.equal(await page.locator('input[autocomplete="new-password"]').count(),2);
    assert.equal(await page.locator('input[name="code"]').count(),0);
    await page.getByText("Back to sign in").click();
    await page.getByText("Forgot password?").click();
    await page.getByText("Send reset email").waitFor();
  }
  await page.goto(login + "#type=invite&access_token=example.test.only");
  await page.getByText(/Ask the owner to assign your role/).waitFor();
  assert.equal(page.url(),login);
  await page.goto(login + "#error_code=otp_expired");
  await page.getByText(/link is invalid or expired/).waitFor();
  assert.equal(page.url(),login);
}
