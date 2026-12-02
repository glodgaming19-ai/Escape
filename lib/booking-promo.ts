export const contactRequired =
  "Please enter at least one customer contact method — mobile number or email address.";

export function promoError(reason?: string | null) {
  switch (reason) {
    case "invalid":
      return "That promo code is invalid.";
    case "expired":
      return "This promo code has expired.";
    case "inactive":
      return "This promo code is inactive.";
    case "archived":
      return "This promo code has been archived.";
    case "exhausted":
      return "This promo code has reached its usage limit.";
    case "package":
      return "This promo code is restricted to another package.";
    case "minimum":
      return "The selected package does not meet this promo code’s minimum spend.";
    default:
      return "The booking price changed. Review the package and promo before trying again.";
  }
}
