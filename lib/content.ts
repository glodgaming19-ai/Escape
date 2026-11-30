export type Plan = {
  id: string;
  platform: string;
  name: string;
  minutes: number;
  price: number;
  active: boolean;
  discount?: number;
  description?: string | null;
  image?: string | null;
  featured?: "recommended" | "best value" | null;
};
export const planTotal = (plan: Plan) => plan.price - (plan.discount ?? 0);
export const plans: Plan[] = [
  {
    id: "quick",
    platform: "ps5",
    name: "Quick Play",
    minutes: 15,
    price: 5000,
    active: true,
  },
  {
    id: "mini",
    platform: "ps5",
    name: "Mini Session",
    minutes: 30,
    price: 9000,
    active: true,
  },
  {
    id: "standard",
    platform: "ps5",
    name: "Standard Play",
    minutes: 60,
    price: 17000,
    active: true,
  },
  {
    id: "marathon",
    platform: "ps5",
    name: "Gaming Marathon",
    minutes: 180,
    price: 47000,
    featured: "recommended",
    active: true,
  },
  {
    id: "ultimate",
    platform: "ps5",
    name: "Ultimate Gaming",
    minutes: 300,
    price: 77000,
    featured: "best value",
    active: true,
  },
  {
    id: "minecraft",
    platform: "pc",
    name: "Minecraft",
    minutes: 60,
    price: 5000,
    active: true,
  },
];
export const settings = {
  start: "2026-12-21",
  end: "2026-12-27",
  open: 600,
  close: 1320,
  paused: false,
  maintenance: false,
  heroImage: "/hero.webp",
  maxAdvance: null as number | null,
  pc: true,
  ps5: true,
  buffer: 0,
  closed: [] as string[],
  instagram: "https://www.instagram.com/itz._gg_/",
  location: "Sagar Colony, Near Shrushti Appartment, Pune",
  headline: "THE NEXT LEVEL OF GAMING STARTS HERE.",
  announcement: "Christmas Gaming Festival · 21–27 December 2026",
};
export const offers = [
  {
    title: "Enter Vice City for just ₹50",
    text: "15 minutes of GTA VI on PlayStation 5.",
    button: "Book Quick Play",
    href: "/book?plan=quick",
    image: "/hero.webp",
    active: true,
  },
  {
    title: "Christmas Eve Gaming Blast",
    text: "24 December · Christmas Eve gaming slots.",
    button: "Explore Available Slots",
    href: "/book?date=2026-12-24",
    image: "/eve.webp",
    active: true,
  },
  {
    title: "Make your Christmas legendary",
    text: "25 December · Spend your holiday at Escape.",
    button: "Book Christmas Slot",
    href: "/book?date=2026-12-25",
    image: "/christmas.webp",
    active: true,
  },
  {
    title: "More gaming. More savings.",
    text: "3 hours for ₹470 · 5 hours for ₹770",
    button: "Explore Packages",
    href: "/pricing",
    image: "/marathon.webp",
    active: true,
  },
  {
    title: "Win a PS5 + GTA VI for one full day",
    text: "One-day gaming access. Participants must complete at least 30 minutes of play.",
    button: "View Event Details",
    href: "/giveaway",
    image: "/prize.webp",
    active: true,
  },
  {
    title: "Build. Explore. Survive.",
    text: "Minecraft PC gaming at ₹50 per hour.",
    button: "Book Minecraft",
    href: "/book?plan=minecraft",
    image: "/pc.webp",
    active: true,
  },
];
export type ArenaEvent = {
  title: string;
  date?: string;
  text: string;
  href: string;
  image?: string;
  start?: string;
  end?: string;
  eligibility?: string;
  rules?: string;
  participants?: number;
  registration?: boolean;
  prize?: string;
};
export const events: ArenaEvent[] = [
  {
    title: "Christmas Eve Gaming Blast",
    date: "2026-12-24",
    text: "Limited Christmas Eve sessions.",
    image: "/eve.webp",
    href: "/book?date=2026-12-24",
  },
  {
    title: "Christmas Day Special",
    date: "2026-12-25",
    text: "Holiday gaming at Escape.",
    image: "/christmas.webp",
    href: "/book?date=2026-12-25",
  },
  {
    title: "Lucky Winner Giveaway",
    text: "A chance to win one day of gaming access. Participants must complete at least 30 minutes of play.",
    href: "/giveaway",
    image: "/prize.webp",
    registration: false,
  },
  {
    title: "Future gaming challenges",
    text: "Ask Escape about upcoming challenges.",
    href: "/contact",
    image: "/marathon.webp",
  },
];
export const faq = [
  [
    "How do I book a gaming session?",
    "Choose a platform, package, date and time, then submit your request for approval.",
  ],
  [
    "Can I play GTA VI for ₹50?",
    "Yes. Quick Play is a 15-minute PS5 session at ₹50, subject to game eligibility and availability.",
  ],
  [
    "Can two people play together?",
    "Standard sessions are solo. Ask about multiplayer or additional controllers before booking.",
  ],
  [
    "Can I book Minecraft and PS5 simultaneously?",
    "Both platforms share one display, so only one session can run at a time.",
  ],
  [
    "Can I extend my gaming session?",
    "Ask the arena. Extensions depend on the schedule and approval.",
  ],
  [
    "Can I request another game?",
    "Yes. Use the custom request form to ask about availability and pricing.",
  ],
  [
    "Can I cancel or reschedule?",
    "Open your secure tracking link and submit a request for the admin to review.",
  ],
  [
    "Where is Escape Gaming Arena located?",
    settings.location +
      ". Confirmed customers can request directions privately.",
  ],
  [
    "How does the lucky-winner event work?",
    "Registration remains closed while the prize arrangements and rules are reviewed.",
  ],
  [
    "How will I know whether my booking is confirmed?",
    "Open your secure tracking link to see the current status.",
  ],
];
export const money = (paise: number) =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: paise % 100 ? 2 : 0,
  }).format(paise / 100);
export function duration(minutes: number) {
  if (minutes < 60) return minutes + " min";
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  if (!remaining) return hours + (hours === 1 ? " hour" : " hours");
  return hours + " hr " + remaining + " min";
}
export const ist = (date: string) =>
  new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(new Date(date));
export const time = (date: string) =>
  new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  }).format(new Date(date));
