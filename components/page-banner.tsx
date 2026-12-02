import Image from "next/image";
import {
  CalendarCheck,
  CalendarDays,
  Gamepad2,
  Gift,
  MapPin,
  Receipt,
  Tag,
} from "lucide-react";
const themes = {
  gaming: {
    text: "Take on Vice City on PS5 or build your own world on PC.",
    art: "/packages/platform-ps5-hd.webp",
    color: "#4fdef7",
    Icon: Gamepad2,
  },
  pricing: {
    text: "Compare quick sessions, extended play and full-day PS5 rentals.",
    art: "/ps5-24h.webp",
    color: "#ffd985",
    Icon: Tag,
  },
  offers: {
    text: "Browse the current promotions and book directly from any offer.",
    art: "/marathon.webp",
    color: "#ff94cc",
    Icon: Gift,
  },
  events: {
    text: "See the festival lineup, eligibility and details for upcoming events.",
    art: "/christmas.webp",
    color: "#ffbd78",
    Icon: CalendarDays,
  },
  book: {
    text: "Choose an experience, check live availability and reserve your slot.",
    color: "#a7a9ff",
    Icon: CalendarCheck,
  },
  track: {
    text: "Check a booking with a private link or verify your email to find your tickets.",
    color: "#79eccc",
    Icon: Receipt,
  },
  contact: {
    text: "Get help with a booking or find Escape Gaming Arena in Pune.",
    art: "/arena-cinematic.webp",
    color: "#a7d3ff",
    Icon: MapPin,
  },
};
export function PageBanner({ page, title }: { page: string; title: string }) {
  const theme = themes[page as keyof typeof themes];
  if (!theme)
    return (
      <section className="page-head">
        <div className="wrap">
          <h1>{title}</h1>
        </div>
      </section>
    );
  const Icon = theme.Icon;
  return (
    <section
      className={"page-head arena-page-banner banner-" + page}
      style={{ "--banner-accent": theme.color } as React.CSSProperties}
    >
      <div className="wrap">
        <div className="arena-banner-copy">
          <h1>{title}</h1>
          <p>{theme.text}</p>
        </div>
        <div className="arena-banner-art" aria-hidden="true">
          {"art" in theme && (
            <Image
              src={theme.art!}
              alt=""
              fill
              sizes="(max-width: 740px) 74px, (max-width: 1250px) 36vw, 480px"
              decoding="async"
            />
          )}
          <span className="arena-banner-icon">
            <Icon size={52} strokeWidth={1.4} />
          </span>
        </div>
      </div>
    </section>
  );
}
