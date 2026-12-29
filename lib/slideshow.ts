export type Offer = {
  title: string;
  text: string;
  image: string;
  mobile?: string;
  button: string;
  href: string;
  active: boolean;
  archived?: boolean;
  start?: string;
  end?: string;
  seconds?: number;
  home?: boolean;
  offers?: boolean;
  featured?: boolean;
};

export type Slideshow = {
  autoplay: boolean;
  seconds: number;
  transitionMs: number;
  transition: "fade" | "slide" | "none";
  progress: boolean;
  arrows: boolean;
  indicators: boolean;
  loop: boolean;
  home: boolean;
  offers: boolean;
};

export const slideshowDefaults: Slideshow = {
  autoplay: true,
  seconds: 6.2,
  transitionMs: 650,
  transition: "fade",
  progress: true,
  arrows: true,
  indicators: true,
  loop: true,
  home: true,
  offers: true,
};

export function eligibleOffers(
  rows: Offer[],
  surface: "home" | "offers",
  now: number,
  legacyExpiry?: number,
) {
  return rows.filter(
    (row) =>
      row.active &&
      !row.archived &&
      row[surface] !== false &&
      (!row.start || Date.parse(row.start) <= now) &&
      (!row.end || Date.parse(row.end) > now) &&
      (legacyExpiry === undefined || Boolean(row.end) || now < legacyExpiry),
  );
}

export function initialOffer(rows: Offer[]) {
  return Math.max(
    0,
    rows.findIndex((row) => row.featured),
  );
}

export function nextOffer(
  current: number,
  direction: number,
  count: number,
  loop: boolean,
) {
  if (count < 2) return 0;
  const target = current + direction;
  return loop
    ? (target + count) % count
    : Math.max(0, Math.min(count - 1, target));
}
