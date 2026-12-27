import { reservationsReleased } from "../lib/deployment";
import { admin } from "../lib/admin";
import { active, launchPlans, rentalWindow } from "./catalog";
import { verifiedKit, type Config } from "./config";

export function staffTrial(env = process.env) {
  return (
    env.VERCEL_ENV === "production" && env.RENTAL_BOOKINGS_ENABLED === "staff"
  );
}

// The pilot shares the real flow. Never cache this decision between requests.
export async function checkoutAccess() {
  return reservationsReleased() || (staffTrial() && !!(await admin()));
}

export function launchReady(c: Config, now: number) {
  const s = c.settings;
  const p = c.products.find((item) => item.id === "PS5" && item.approved);
  return (
    !!p &&
    !s.paused &&
    !s.maintenance &&
    s.policiesApproved &&
    s.deliveryEnabled &&
    active(s.opens, s.closes, now) &&
    c.addons.every(
      (a) => !a.enabled || a.kind !== "CONTROLLER" || a.price === 25000,
    ) &&
    !s.manualFallback &&
    s.maxDays === 7 &&
    s.holdMinutes >= 11 &&
    s.earliest === rentalWindow.earliest &&
    s.latestReturn === rentalWindow.latestReturn &&
    launchPlans.every((plan, i) => plan.price === p.plans[i]?.price) &&
    c.areas.some(
      (a) => a.enabled && (!s.radiusKm || a.distanceKm <= s.radiusKm),
    ) &&
    verifiedKit(c, now)
  );
}

export function mailReady() {
  return !!(
    process.env.RESEND_API_KEY?.trim() && process.env.TICKET_EMAIL_FROM?.trim()
  );
}
