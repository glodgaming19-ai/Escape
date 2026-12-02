import Link from "next/link";
import { getImageProps } from "next/image";
import { StatusPill } from "./status-pill";
import {
  ArrowRight,
  CalendarDays,
  Gamepad2,
  MapPin,
  Monitor,
  Snowflake,
  Ticket,
  Clock3,
  ShieldCheck,
  Zap,
  Gift,
} from "lucide-react";
import {
  Header,
  Footer,
  Countdown,
  Carousel,
  PlatformCards,
  MobileBookLink,
} from "./ui";
import { eligibleOffers, slideshowDefaults } from "../lib/slideshow";
import { content } from "../lib/db";
import { passArtwork } from "../lib/payment-display";
import { money, duration, planTotal } from "../lib/content";
export type Arena = Awaited<ReturnType<typeof content>>;
export function Shell({
  data,
  children,
}: {
  data: Arena;
  children: React.ReactNode;
}) {
  return (
    <>
      <div className="announcement" data-motion="announcement">
        <Snowflake size={14} />
        {data.settings.announcement}
        <Snowflake size={14} />
      </div>
      <Header />
      <main className="arena-public">
        {data.settings.maintenance ? (
          <section className="wrap section">
            <h1>Escape Gaming Arena is undergoing maintenance</h1>
            <p>Get updates from the arena on Instagram.</p>
            <a className="button" href={data.settings.instagram}>
              Contact on Instagram
            </a>
          </section>
        ) : (
          children
        )}
      </main>
      <Footer config={data.settings} />
      <MobileBookLink />
    </>
  );
}
export function Heading({
  label,
  title,
  description,
}: {
  label: string;
  title: string;
  description?: string;
}) {
  return (
    <div className="section-heading">
      <div className="eyebrow">{label}</div>
      <h2>{title}</h2>
      {description && <p>{description}</p>}
    </div>
  );
}
export function Faq({ data }: { data: Arena }) {
  return (
    <section className="section wrap">
      <Heading label="GOOD TO KNOW" title="Frequently asked questions" />
      <div className="faq">
        {data.faq.map(([q, a]) => (
          <details key={q}>
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
export function OfferSection({
  data,
  all = false,
}: {
  data: Arena;
  all?: boolean;
}) {
  const surface = all ? "offers" : "home";
  const config = data.slideshow ?? slideshowDefaults;
  if (!config[surface])
    return all ? (
      <p className="section wrap">There are no featured offers to show.</p>
    ) : null;
  const expiry = data.slideshow
    ? undefined
    : Date.parse(data.settings.end + "T00:00:00+05:30") + 86400000;
  const slides = eligibleOffers(data.offers, surface, Date.now(), expiry);
  return (
    <section className="section wrap featured-offers" id="offers">
      {!all && (
        <div className="section-row">
          <Heading label="FESTIVAL SPECIALS" title="Featured offers" />
          <Link className="text-link" href="/offers">
            View all offers <ArrowRight size={16} />
          </Link>
        </div>
      )}
      {slides.length ? (
        <Carousel slides={slides} config={config} standalone={all} />
      ) : (
        <p>No offers are active right now.</p>
      )}
    </section>
  );
}
export function PriceSection({ data }: { data: Arena }) {
  const hourly = data.plans.find(
    (p) => p.id === "standard" && p.minutes === 60 && p.active,
  );
  const base = hourly ? planTotal(hourly) : 0;
  const today = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Asia/Kolkata",
  }).format(new Date());
  return (
    <section className="section wrap pricing-catalog">
      <nav className="catalog-nav" aria-label="Package categories">
        <a href="#ps5">
          <Gamepad2 size={17} /> PS5 sessions
        </a>
        <a href="#rental">
          <Ticket size={17} /> Take-home rental
        </a>
        <a href="#pc">
          <Monitor size={17} /> PC gaming
        </a>
      </nav>
      {["ps5", "pc"].map((platform) => (
        <div id={platform} key={platform} className="price-category">
          <Heading
            label={platform === "ps5" ? "PLAYSTATION 5" : "PC GAMING"}
            title={
              platform === "ps5"
                ? "Choose your PS5 session"
                : "Build your own adventure"
            }
          />
          <div className="price-grid v2-price-grid">
            {data.plans
              .filter((p) => p.platform === platform)
              .sort((a, b) => a.minutes - b.minutes)
              .map((p, i) => {
                const flagship = p.minutes === 1440;
                const customImage =
                  p.image &&
                  !(
                    p.id === "ps5-24h" && p.image === "/packages/ps5-24h.webp"
                  ) &&
                  ![
                    "/hero.webp",
                    "/marathon.webp",
                    "/ps5-24h.webp",
                    "/pc.webp",
                  ].includes(p.image);
                const art = customImage
                  ? p.image!
                  : passArtwork(p.id, p.platform);
                const price = planTotal(p);
                const saving =
                  platform === "ps5" && p.minutes >= 180
                    ? Math.round((base * p.minutes) / 60) - price
                    : 0;
                const available =
                  p.active &&
                  data.settings[platform as "ps5" | "pc"] &&
                  !data.settings.paused &&
                  !data.settings.maintenance &&
                  (p.booking_mode === "rental"
                    ? (data.settings.rental?.end ?? data.settings.end)
                    : data.settings.end) >= today &&
                  (!p.available_until || p.available_until >= today) &&
                  (!p.available_from ||
                    p.available_from <=
                      (p.booking_mode === "rental"
                        ? (data.settings.rental?.end ?? data.settings.end)
                        : data.settings.end));
                return (
                  <article
                    id={p.id === "ps5-24h" ? "rental" : undefined}
                    className={
                      "v2-price-card " +
                      (flagship ? "flagship" : p.featured ? "highlight" : "")
                    }
                    key={p.id}
                    style={{ "--card-order": i % 5 } as React.CSSProperties}
                  >
                    <div className="v2-price-art">
                      {platform === "ps5" && i === 0 ? (
                        <img
                          src={art}
                          alt=""
                          width={414}
                          height={231}
                          fetchPriority="high"
                        />
                      ) : (
                        <img
                          {...getImageProps({
                            src: art,
                            alt: "",
                            fill: true,
                            unoptimized: art.startsWith("https:"),
                            sizes: flagship
                              ? "auto, (max-width: 420px) 92vw, (max-width: 700px) 50vw, (max-width: 920px) 45vw, (max-width: 1220px) 35vw, 335px"
                              : "(max-width: 540px) 92vw, (max-width: 940px) 46vw, 400px",
                          }).props}
                        />
                      )}
                      <div className="price-art-tags">
                        <span>
                          {platform === "ps5" ? "PS5" : "PC"} ·{" "}
                          {duration(p.minutes)}
                        </span>
                        {(flagship || p.featured) && (
                          <span className="package-highlight">
                            {flagship ? "Flagship experience" : p.featured}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="v2-price-copy">
                      <h3>{p.name}</h3>
                      <div className="package-price">
                        <strong>{money(price)}</strong>
                        {p.minutes >= 60 && (
                          <span>
                            {money(Math.round((price * 60) / p.minutes))} / hr
                          </span>
                        )}
                      </div>
                      {p.description && <p>{p.description}</p>}
                      <ul>
                        <li>
                          {p.booking_mode === "rental"
                            ? "Take-home console rental · DualSense controller"
                            : platform === "ps5"
                              ? "Private solo play · DualSense controller"
                              : "Solo play · Keyboard and mouse"}
                        </li>
                        {p.booking_mode === "rental" ? (
                          <li>
                            Scheduled pickup and return ·{" "}
                            <Link href="/policies#booking">Booking terms</Link>
                          </li>
                        ) : (
                          <li>
                            {platform === "ps5"
                              ? "Age eligibility applies"
                              : "One shared arena display"}
                          </li>
                        )}
                      </ul>
                      {saving > 0 && (
                        <p className="package-savings">
                          Save {money(saving)} compared with hourly play
                        </p>
                      )}
                      <div className="package-actions">
                        <StatusPill
                          value={
                            available ? "check availability" : "unavailable"
                          }
                        />
                        {available && (
                          <Link
                            className="button"
                            data-magnetic
                            href={"/book?plan=" + p.id}
                            aria-label={"Book " + p.name}
                          >
                            Book now <ArrowRight size={16} />
                          </Link>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
          </div>
        </div>
      ))}
      <div className="panel custom pricing-custom">
        <div>
          <h3>Build a custom session</h3>
          <p>Ask about additional time, games or equipment.</p>
          <Link className="button secondary" href="/book?mode=custom">
            Request a quote
          </Link>
        </div>
        <img
          {...getImageProps({
            src: "/packages/custom.webp",
            alt: "",
            width: 414,
            height: 231,
            sizes: "(max-width: 600px) 90vw, 414px",
          }).props}
        />
      </div>
    </section>
  );
}
export function EventSection({
  data,
  standalone = false,
}: {
  data: Arena;
  standalone?: boolean;
}) {
  return (
    <section className="section wrap">
      {!standalone && (
        <Heading label="FESTIVAL LINEUP" title="Events at Escape" />
      )}
      <div className="event-grid">
        {data.events.map((e) => {
          const daysToGo = e.date
            ? Math.ceil(
                (Date.parse(e.date + "T00:00:00+05:30") - Date.now()) /
                  86400000,
              )
            : 0;
          return (
            <article className="panel" key={e.title}>
              {e.image ? (
                <img
                  className="event-image"
                  src={e.image}
                  alt=""
                  loading="lazy"
                />
              ) : (
                <CalendarDays className="accent" />
              )}
              {e.date && (
                <p className="eyebrow">
                  <time dateTime={e.date}>
                    {new Intl.DateTimeFormat("en-IN", {
                      day: "numeric",
                      month: "long",
                      timeZone: "UTC",
                    }).format(new Date(e.date))}
                  </time>
                  {daysToGo > 0 &&
                    " · " +
                      daysToGo +
                      (daysToGo === 1 ? " day to go" : " days to go")}
                </p>
              )}
              {standalone ? <h2>{e.title}</h2> : <h3>{e.title}</h3>}
              <p>{e.text}</p>
              {(e.start || e.end) && (
                <p>{[e.start, e.end].filter(Boolean).join(" – ")} IST</p>
              )}
              {typeof e.registration === "boolean" && (
                <p>
                  {e.registration ? "Registration open" : "Registration closed"}
                </p>
              )}
              {(e.eligibility || e.rules || e.participants || e.prize) && (
                <details>
                  <summary>Event information</summary>
                  {e.eligibility && <p>{e.eligibility}</p>}
                  {e.rules && <p>{e.rules}</p>}
                  {e.participants && <p>Capacity {e.participants}</p>}
                  {e.prize && <p>{e.prize}</p>}
                </details>
              )}
              <Link className="text-link" href={e.href}>
                Explore event <ArrowRight size={16} />
              </Link>
            </article>
          );
        })}
      </div>
    </section>
  );
}
export function Home({ data }: { data: Arena }) {
  const defaultHero = data.settings.heroImage === "/hero.webp";
  const mobileHero = getImageProps({
    src: "/hero-mobile.webp",
    width: 760,
    height: 851,
    alt: "",
    sizes: "100vw",
  }).props;
  const desktopHero = getImageProps({
    src: "/hero.webp",
    width: 1600,
    height: 900,
    alt: "",
    sizes: "100vw",
    loading: "eager",
    fetchPriority: "high",
  }).props;
  const quickPlan = data.plans.find((p) => p.id === "quick");
  const schema = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: "Escape Gaming Arena",
    description: "Advance-booked solo gaming sessions in Pune.",
    areaServed: { "@type": "City", name: "Pune" },
    sameAs: [data.settings.instagram],
  }).replace(/</g, "\\u003c");
  return (
    <Shell data={data}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: schema }}
      />
      <section className="hero premium-hero escape-hero" data-motion="hero">
        <picture className="hero-art" aria-hidden="true">
          {defaultHero && (
            <source
              media="(max-width: 760px)"
              srcSet={mobileHero.srcSet}
              sizes="100vw"
            />
          )}
          {defaultHero ? (
            <img {...desktopHero} />
          ) : (
            <img
              src={data.settings.heroImage}
              width={1600}
              height={900}
              alt=""
              fetchPriority="high"
              decoding="async"
            />
          )}
        </picture>
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <div className="festival">
              <Gamepad2 size={16} /> PS5 AND PC GAMING · PUNE
            </div>
            <h1>
              {data.settings.headline ===
              "THE NEXT LEVEL OF GAMING STARTS HERE." ? (
                <>
                  <span className="hero-line">THE NEXT LEVEL</span>
                  <span className="hero-line">OF GAMING</span>
                  <em className="hero-line">STARTS HERE.</em>
                </>
              ) : (
                <span className="hero-line">{data.settings.headline}</span>
              )}
            </h1>
            <p>
              Your screen. Your session. Play on PS5 or PC at Escape, or take
              the console home for the day.
            </p>
            <div className="hero-offer">
              <Gamepad2 size={21} />
              <strong>
                PLAY GTA VI FROM{" "}
                <em>{money(quickPlan ? planTotal(quickPlan) : 5000)}</em>
              </strong>
              <span> / 15 min</span>
            </div>
            <div className="actions">
              <Link className="button" data-magnetic href="/book">
                Book Your Slot <ArrowRight size={18} />
              </Link>
              <Link className="button secondary" href="/pricing">
                Explore Gaming Plans
              </Link>
            </div>
          </div>
          <aside className="hero-count">
            <Countdown start={data.settings.start} end={data.settings.end} />
            <Link href="/pricing#ps5" className="text-link">
              See the lineup <ArrowRight size={14} />
            </Link>
          </aside>
        </div>
        <div className="hero-location">
          <MapPin size={14} /> PUNE, INDIA
        </div>
      </section>
      <div className="strip">
        <div className="wrap strip-inner">
          <span>
            <CalendarDays /> Advance booking only
          </span>
          <span>
            <Ticket /> Digital check-in pass
          </span>
          <span>
            <Gamepad2 /> Private solo sessions
          </span>
          <span>
            <MapPin /> Pune, Maharashtra
          </span>
        </div>
      </div>
      <section className="section wrap home-platforms">
        <Heading label="PICK YOUR PLATFORM" title="Find your next game" />
        <PlatformCards />
      </section>
      <OfferSection data={data} />
      <section className="section wrap">
        <Heading label="THE ESCAPE EXPERIENCE" title="Why play at Escape?" />
        <div className="feature-grid">
          {[
            [Zap, "Affordable gaming"],
            [Gamepad2, "Premium PS5 experience"],
            [CalendarDays, "Easy online booking"],
            [Clock3, "Flexible packages"],
            [Gift, "Festival offers"],
            [ShieldCheck, "Private sessions"],
            [Monitor, "Custom requests"],
            [Ticket, "Transparent pricing"],
          ].map(([Icon, label]) => {
            const Feature = Icon as typeof Zap;
            return (
              <div className="panel" key={String(label)}>
                <Feature className="accent" size={20} />
                <strong>{String(label)}</strong>
              </div>
            );
          })}
        </div>
      </section>
      <section className="section wrap how-section" id="how-it-works">
        <Heading label="BOOK IN MINUTES" title="How it works" />
        <ol className="how-timeline">
          {[
            {
              Icon: Gamepad2,
              title: "Pick your platform",
              detail: "Play on PS5 or PC, or take home the PS5.",
            },
            {
              Icon: Ticket,
              title: "Choose a package",
              detail: "Find the right session or rental for you.",
            },
            {
              Icon: CalendarDays,
              title: "Select a date and time",
              detail: "Check live availability before you book.",
            },
            {
              Icon: ShieldCheck,
              title: "Get your gaming pass",
              detail: "Open your pass once payment is confirmed.",
            },
          ].map(({ Icon, title, detail }, i) => (
            <li
              key={title}
              data-motion="reveal"
              style={{ "--motion-order": i } as React.CSSProperties}
            >
              <div className="how-icon">
                <Icon size={21} aria-hidden="true" />
              </div>
              <div>
                <h3>{title}</h3>
                <p>{detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      <EventSection data={data} />
      <Faq data={data} />
    </Shell>
  );
}
