import Link from "next/link";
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
import { content } from "../lib/db";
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
      <div className="announcement">
        <Snowflake size={14} />
        {data.settings.announcement}
        <Snowflake size={14} />
      </div>
      <Header />
      <main>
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
  const now = Date.now();
  const expired =
    now >= Date.parse(data.settings.end + "T00:00:00+05:30") + 86400000;
  const slides = (
    data.offers as ((typeof data.offers)[number] & {
      start?: string;
      end?: string;
    })[]
  ).filter(
    (s) =>
      s.active &&
      (!expired || !!s.end) &&
      (!s.start || Date.parse(s.start) <= now) &&
      (!s.end || Date.parse(s.end) > now),
  );
  return (
    <section className="section wrap" id="offers">
      <div className="section-row">
        <Heading label="FESTIVAL SPECIALS" title="Featured offers" />
        {!all && (
          <Link className="text-link" href="/offers">
            View all offers <ArrowRight size={16} />
          </Link>
        )}
      </div>
      <Carousel slides={slides} />
      {!slides.length && <p>No offers are active right now.</p>}
      {all && (
        <div className="event-grid">
          {slides.map((s) => (
            <article className="panel" key={s.title}>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
              <Link className="text-link" href={s.href}>
                {s.button} <ArrowRight size={16} />
              </Link>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
export function PriceSection({ data }: { data: Arena }) {
  return (
    <section className="section wrap">
      {["ps5", "pc"].map((platform) => (
        <div id={platform} key={platform}>
          <Heading
            label={platform === "ps5" ? "PLAYSTATION 5" : "MINECRAFT ON PC"}
            title={platform === "ps5" ? "PS5 gaming plans" : "PC gaming plans"}
          />
          <div className="price-grid">
            {data.plans
              .filter((p) => p.platform === platform)
              .map((p) => {
                const hourly = data.plans.find(
                  (i) => i.id === "standard" && i.minutes === 60 && i.active,
                );
                const base = hourly ? planTotal(hourly) : 0;
                const saving =
                  p.minutes >= 180 &&
                  p.platform === "ps5" &&
                  (base * p.minutes) / 60 - planTotal(p);
                return (
                  <article
                    className={"panel price " + (p.featured ? "featured" : "")}
                    key={p.id}
                  >
                    <span className="eyebrow">
                      {p.id === "ps5-24h"
                        ? "SPECIAL OFFER"
                        : p.featured?.toUpperCase() || duration(p.minutes)}
                    </span>
                    <h3>{p.name}</h3>
                    {p.image && (
                      <img
                        className="plan-image"
                        src={p.image}
                        alt=""
                        loading="lazy"
                      />
                    )}
                    <strong>{money(planTotal(p))}</strong>
                    {p.description && <p>{p.description}</p>}
                    {p.id === "ps5-24h" && (
                      <p>
                        {p.active &&
                        data.settings.overnight &&
                        data.settings.ps5 &&
                        !data.settings.paused
                          ? "Overnight sessions enabled. Check live availability."
                          : "Overnight sessions are currently unavailable."}{" "}
                        <Link className="text-link" href="/policies#booking">
                          Terms
                        </Link>
                      </p>
                    )}
                    <p>
                      {duration(p.minutes)} · Solo session
                      <br />
                      {p.platform === "ps5"
                        ? "DualSense controller · Age eligibility applies"
                        : "Keyboard and mouse · One shared display"}
                    </p>
                    {typeof saving === "number" && saving > 0 && (
                      <p className="accent">
                        Save {money(saving)} vs hourly play
                      </p>
                    )}
                    {p.active &&
                    data.settings[p.platform as "ps5" | "pc"] &&
                    !data.settings.paused &&
                    (p.minutes < 1440 || data.settings.overnight) ? (
                      <Link className="button" href={"/book?plan=" + p.id}>
                        Select Plan <ArrowRight size={16} />
                      </Link>
                    ) : (
                      <span>Unavailable</span>
                    )}
                  </article>
                );
              })}
          </div>
        </div>
      ))}
      <div className="panel custom">
        <h3>Want more?</h3>
        <p>
          Ask about extra time, additional games, controllers or multiplayer.
          Special requests are subject to availability and quotation.
        </p>
        <Link className="button secondary" href="/book?mode=custom">
          Request Custom Package
        </Link>
      </div>
    </section>
  );
}
export function EventSection({ data }: { data: Arena }) {
  return (
    <section className="section wrap">
      <Heading label="FESTIVAL LINEUP" title="Events at Escape" />
      <div className="event-grid">
        {data.events.map((e) => (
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
                {new Intl.DateTimeFormat("en-IN", {
                  day: "numeric",
                  month: "long",
                  timeZone: "UTC",
                }).format(new Date(e.date))}
              </p>
            )}
            <h3>{e.title}</h3>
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
        ))}
      </div>
    </section>
  );
}
export function Home({ data }: { data: Arena }) {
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
      <section className="hero">
        <picture className="hero-art" aria-hidden="true">
          {data.settings.heroImage === "/hero.webp" && (
            <source media="(max-width: 760px)" srcSet="/hero-mobile.webp" />
          )}
          <img
            src={data.settings.heroImage}
            width={1600}
            height={900}
            alt=""
            fetchPriority="high"
            decoding="async"
          />
        </picture>
        <div className="wrap hero-inner">
          <div className="hero-copy">
            <div className="festival">
              <Gamepad2 size={16} /> PRIVATE PS5 AND PC SESSIONS
            </div>
            <h1>
              {data.settings.headline ===
              "THE NEXT LEVEL OF GAMING STARTS HERE." ? (
                <>
                  THE NEXT LEVEL
                  <br />
                  OF GAMING
                  <br />
                  <em>STARTS HERE.</em>
                </>
              ) : (
                data.settings.headline
              )}
            </h1>
            <p>
              Your own screen, your favourite games. Book a private PS5 or PC
              session at Escape in Pune.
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
              <Link className="button" href="/book">
                Book Your Slot <ArrowRight size={18} />
              </Link>
              <Link className="button secondary" href="/pricing">
                Explore Gaming Plans
              </Link>
            </div>
          </div>
          <div className="hero-count">
            <Countdown start={data.settings.start} end={data.settings.end} />
          </div>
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
            <Ticket /> Limited booking slots
          </span>
          <span>
            <Gamepad2 /> Private solo sessions
          </span>
          <span>
            <MapPin /> Pune, Maharashtra
          </span>
        </div>
      </div>
      <OfferSection data={data} />
      <section className="section wrap">
        <Heading
          label="PICK YOUR PLATFORM"
          title="Choose your gaming experience"
        />
        <PlatformCards />
      </section>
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
      <section className="section wrap">
        <Heading label="BOOK IN MINUTES" title="How it works" />
        <div className="feature-grid">
          {[
            "Pick your platform",
            "Choose a package",
            "Select a date and time",
            "Submit for confirmation",
          ].map((s, i) => (
            <div className="panel" key={s}>
              <span className="eyebrow">STEP {i + 1}</span>
              <strong>{s}</strong>
            </div>
          ))}
        </div>
      </section>
      <EventSection data={data} />
      <Faq data={data} />
    </Shell>
  );
}
