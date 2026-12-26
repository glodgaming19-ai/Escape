import { instagramHandle } from "../lib/site";
export const day = 86400000;
export const dateKey = (t: number) =>
  new Date(t + 19800000).toISOString().slice(0, 10);
export const ist = (d: string, h = "00:00") =>
  Date.parse(d + "T" + h + ":00+05:30");
export const stamp = (t: number) =>
  new Date(t).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
export const money = (p: number) =>
  "₹" + ((p || 0) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const policyNames = [
  "Rental terms and conditions",
  "Cancellation and refunds",
  "Privacy",
  "Security deposit",
  "Delivery and collection",
  "Equipment damage",
];
export const policyPaths = [
  "terms",
  "refunds",
  "privacy",
  "deposit",
  "delivery",
  "damage",
];
export const policies = [
  "An eligible adult must enter this agreement as renter or guardian. Observe all game age ratings and supervise younger players. Requests require approval, availability and verified payment of rental charges and any deposit before handover. We only supply equipment authorised for onward rental. Ownership stays with the rightful owner. You may use the kit temporarily and must never sell, transfer, pawn or sub-rent it. Each rental day lasts 24 hours from the agreed handover. Game access is limited to the licensed title and rental period on the supplied console. Never share account credentials or change security settings. Report access problems to support. Sign out of personal accounts before return. Return everything on time. Request extensions in advance and wait for approval. No undisclosed late charges apply.",
  "Request cancellation or a change through Track Order as early as possible. We will confirm the outcome and any refund in writing. No undisclosed penalties apply. If we cancel, cannot supply equipment or cannot deliver, you may choose a suitable new date or a refund for unprovided service. Report defects immediately through support. We will arrange troubleshooting and an appropriate repair, replacement or refund for the affected period, subject to applicable law.",
  "We use your contact and delivery details to check eligibility, fulfil orders, process payments, provide support and maintain required records. Only authorised staff may access the delivery address. We use hosting and storage providers to operate this service. Keep private tracking links secure. Contact support to request access, corrections or deletion, subject to record-keeping obligations.",
  "Any refundable deposit is shown separately before submission. We record condition at delivery and on return. After inspection we reconcile the deposit and return the balance. We explain any proposed deductions with evidence and reasonable costs. You can challenge a deduction through support.",
  "We deliver and collect free of charge for confirmed orders in supported Pune service areas. Provide an accurate address and ensure an eligible adult is available for both appointments. If an appointment fails, contact support to arrange another time. Unsupported areas require an enquiry before reservation.",
  "Keep equipment dry and secure. Do not open, modify or deliberately damage it. Inspect the kit with staff at handover and report defects promptly. We compare the initial and return checklists and photos. Normal wear is excluded. We review loss, missing accessories or damage individually and share evidence and reasonable costs before any deduction.",
];
export const launchPlans = [
  "Quick Escape",
  "Double Play",
  "Extended Escape",
  "Gaming Plus",
  "Gaming Marathon",
  "Ultimate Escape",
  "Weekly Legend",
].map((name, i) => ({
  name,
  price: [999, 1899, 2799, 3699, 4599, 5399, 6199][i] * 100,
}));
export const ps5 = {
  id: "PS5",
  name: "PlayStation 5 Gaming Experience",
  description:
    "A PlayStation 5 delivered to your door, ready to connect to your TV.",
  specs: "PS5 console · DualSense wireless controller · HDMI and power cables",
  kit: "PS5,CONTROLLER,GAME",
  images: "/promo1.webp,/promo5.webp,/promo6.webp",
  deposit: 0,
  conditions: "One compatible game is included. Ask us about available titles.",
  approved: true,
  plans: launchPlans,
};
export const rentalWindow = {
  earliest: "2026-12-30",
  latestReturn: "2027-01-06",
};
export const launchSlides = [
  [
    "NEXT-GEN GAMING. DELIVERED.",
    "Starting at {daily}/day",
    "Rent Now",
    "/rent",
  ],
  [
    "NEW YEAR. NEW GAME.",
    "Rental dates · {window}",
    "Reserve Your Console",
    "/rent",
  ],
  [
    "NO DELIVERY FEES. NO HIDDEN SURPRISES.",
    "Free doorstep delivery and collection in eligible areas.",
    "Check Your Area",
    "/#area",
  ],
  [
    "VICE CITY AWAITS.",
    "Explore the verified game bundle.",
    "Explore Gaming Combo",
    "/rent",
  ],
  [
    "7 DAYS OF NEXT-GEN GAMING",
    "{week} for a week · {average} per day",
    "Explore Weekly Plan",
    "/rent?days=7",
  ],
  [
    "UPGRADE YOUR SETUP",
    "Check your dates for extra controllers. Monitors and games on enquiry.",
    "Explore Add-ons",
    "/addons",
  ],
].map(([title, copy, cta, url], i) => ({
  id: String(i + 1),
  title,
  copy,
  cta,
  url,
  image:
    ([1, 2, 4, 5].includes(i) ? "/campaign" : "/promo") + (i + 1) + ".webp",
  mobile:
    ([1, 2, 4, 5].includes(i) ? "/campaign" : "/promo") + (i + 1) + "-sm.webp",
  position: i + 1,
  from: "2026-01-01",
  until: rentalWindow.latestReturn,
  enabled: i !== 3,
  rightsVerified: false,
}));
export const website = {
  headline: "YOUR NEXT GAMING UPGRADE. DELIVERED.",
  intro:
    "Free delivery and collection in eligible Pune areas. Each rental day gives you a full 24 hours.",
  hero: "/rentals.webp",
  mobileHero: "/rentals-sm.webp",
  instagram: instagramHandle,
  contact: "For rental help, send an enquiry or message us on Instagram.",
  announcement: "",
  campaign: "New Year Gaming Special",
  faq: [
    {
      question: "How long is one day?",
      answer:
        "One full day is 24 hours from your agreed handover time. We arrange collection for the same time on your return date.",
    },
    {
      question: "Can I choose a game?",
      answer:
        "Send your preferred titles through our enquiry form. We confirm availability, permissions and any additional cost before adding a game.",
    },
    {
      question: "Is delivery really free?",
      answer:
        "Yes. Delivery and return collection cost ₹0 for confirmed orders in eligible Pune locations.",
    },
    {
      question: "Can I keep the console longer?",
      answer:
        "Request extra days in Track Order. An extension needs approval and depends on equipment availability.",
    },
    {
      question: "When is my rental confirmed?",
      answer:
        "We review your request, verify contact details and confirm payment separately. Submitting a request does not guarantee a reservation.",
    },
  ],
};
export const controls = {
  opens: "2026-12-28",
  closes: "2027-01-05",
  ...rentalWindow,
  manualFallback: false,
  gtaVerified: false,
  maxDays: 7,
  handoverTimes: "10:00,12:00,14:00,18:00",
  collectionTimes: "10:00,12:00,14:00,18:00",
  bufferMinutes: 120,
  holdMinutes: 30,
  deliveryEnabled: false,
  radiusKm: 0,
  restrictions: "",
  paymentInstructions: "",
  refundTimeline: "",
  policiesApproved: false,
  paused: true,
  maintenance: false,
};
export const split = (v: string) =>
  v
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);
export const active = (from: string, until: string, now: number) =>
  dateKey(now) >= from && dateKey(now) <= until;
export type Product = typeof ps5;
export type Addon = {
  id: string;
  name: string;
  kind: string;
  price: number;
  cost: number;
  enabled: boolean;
  approved: boolean;
};
export type Area = {
  pin: string;
  locality: string;
  distanceKm: number;
  enabled: boolean;
};
export type Shop = {
  automatic?: boolean;
  products: Product[];
  website: typeof website;
  slides: typeof launchSlides;
  addons: (Omit<Addon, "cost"> & { quantity: number })[];
  settings: Omit<typeof controls, "paymentInstructions">;
  policies: string[];
  version: string;
  online: boolean;
};
export const baseShop: Shop = {
  products: [ps5],
  website,
  slides: launchSlides.filter((x) => x.enabled),
  addons: [],
  settings: controls,
  policies,
  version: "1",
  online: false,
};
export const stages = [
  "Pending Approval",
  "Under Review",
  "Approved",
  "Awaiting Payment",
  "Confirmed",
  "Preparing",
  "Out for Delivery",
  "Delivered",
  "Rental Active",
  "Return Due",
  "Collection Scheduled",
  "Returned",
  "Under Inspection",
  "Inspected",
  "Completed",
];
export const ended = ["Expired", "Rejected", "Cancelled", "Completed"];
export function requestStatus(r: { topic: string; status: string }) {
  return r.topic === "Feedback"
    ? r.status === "Completed"
      ? "Resolved"
      : r.status === "Declined"
        ? "Rejected"
        : r.status
    : r.status;
}
export const feedbackAreas = [
  "Website",
  "Booking",
  "Delivery",
  "Equipment",
  "Payment",
  "Customer support",
  "Other",
];
export const publicTopics = [
  "Game or accessory",
  "Delivery area",
  "Waitlist",
  "Support",
  "Feedback",
];
export const supportTopics = [
  ...publicTopics,
  "Extension",
  "Reschedule",
  "Cancellation",
];
export const api = async (
  action: string,
  data: object = {},
  signal?: AbortSignal,
) => {
  const res = await fetch("/api/rentals", {
    signal: signal
      ? AbortSignal.any([signal, AbortSignal.timeout(20000)])
      : AbortSignal.timeout(20000),
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, action }),
  });
  const out = await res
    .json()
    .catch(() => ({ error: "Service unavailable. Try again." }));
  if (!res.ok) throw Error(out.error || "Unable to complete this request.");
  return out;
};
