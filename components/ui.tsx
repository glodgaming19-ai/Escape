"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useRef } from "react";
import {
  ArrowRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Instagram,
  MapPin,
  Phone,
  Menu,
  Monitor,
  Pause,
  Play,
  X,
} from "lucide-react";
import { contactPhoneLabel, offers, settings } from "../lib/content";
import { ArenaAudio } from "./arena-audio";
export const links = [
  ["Home", "/"],
  ["Gaming", "/gaming"],
  ["Pricing", "/pricing"],
  ["Offers", "/offers"],
  ["Events", "/events"],
  ["Track Booking", "/track"],
  ["Contact", "/contact"],
];
export function Brand() {
  return (
    <Link
      className="brand"
      data-motion="logo"
      href="/"
      aria-label="Escape Gaming Arena home"
    >
      <img
        className="brand-art"
        src="/escape-logo.webp"
        alt="Escape Gaming Arena"
        width={104}
        height={83}
      />
    </Link>
  );
}
export function Header() {
  const current = usePathname();
  const [open, set] = useState(false);

  return (
    <header>
      <div className="wrap nav">
        <Brand />
        <button
          className="icon mobile-menu"
          aria-label={open ? "Close menu" : "Open menu"}
          aria-expanded={open}
          onClick={() => set(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav className={open ? "expanded" : ""}>
          {links.map(([name, to]) => (
            <Link
              key={to}
              href={to}
              onClick={() => set(false)}
              aria-current={current === to ? "page" : undefined}
            >
              {name}
            </Link>
          ))}
        </nav>
        <ArenaAudio />
        <Link
          className="button nav-book"
          href="/book"
          onClick={() => set(false)}
        >
          <CalendarDays size={17} /> Book Now
        </Link>
      </div>
    </header>
  );
}
export function MobileBookLink() {
  const path = usePathname();
  return ["/book", "/track", "/pay-extension", "/pricing"].includes(
    path,
  ) ? null : (
    <Link className="button mobile-sticky" href="/book">
      <CalendarDays size={16} /> Book Now
    </Link>
  );
}
export function Footer({ config }: { config: typeof settings }) {
  return (
    <footer>
      <div className="wrap footgrid">
        <div>
          <Brand />
          <p>
            A private home gaming zone in Pune.
            <br />
            Enter. Play. Escape.
          </p>
        </div>
        <div>
          <b>Explore</b>
          <Link href="/pricing">Gaming packages</Link>
          <Link href="/events">Festival events</Link>
          <Link href="/track">Track your booking</Link>
          <Link href="/admin">Staff login</Link>
        </div>
        <div>
          <b>Visit Escape</b>
          <p>
            <MapPin size={15} /> {config.location}
          </p>
          <a href={"tel:" + config.contactPhone}>
            <Phone size={15} /> Call {contactPhoneLabel(config.contactPhone)}
          </a>
          <a href={config.instagram}>
            <Instagram size={15} /> @itz._gg_
          </a>
        </div>
        <div>
          <b>Information</b>
          <Link href="/policies#booking">Booking policies</Link>
          <Link href="/policies#privacy">Privacy policy</Link>
          <Link href="/policies#terms">Terms and conditions</Link>
          <Link href="/policies#cancellation">
            Cancellation and refund policy
          </Link>
        </div>
      </div>
      <div className="wrap copyright">
        © {new Date().getFullYear()} Escape Gaming Arena
      </div>
    </footer>
  );
}
export function Countdown({ start, end }: { start: string; end: string }) {
  const [now, set] = useState<number | null>(null);
  useEffect(() => {
    const tick = () => set(Date.now());
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);
  const from = Date.parse(start + "T00:00:00+05:30");
  const until = Date.parse(end + "T00:00:00+05:30") + 86400000;
  const active = now !== null && now >= from;
  const seconds =
    now === null
      ? 0
      : Math.max(0, Math.floor(((active ? until : from) - now) / 1000));
  return (
    <div className="countdown">
      <div className="count-head">
        <CalendarDays size={16} />
        <span>
          {active
            ? seconds
              ? "FESTIVAL ENDS IN"
              : "FESTIVAL HAS ENDED"
            : "FESTIVAL STARTS IN"}
        </span>
      </div>
      {(!active || seconds > 0) && (
        <div className="digits">
          {[
            ["Days", 86400, 0],
            ["Hours", 3600, 24],
            ["Minutes", 60, 60],
            ["Seconds", 1, 60],
          ].map(([label, unit, mod]) => (
            <div key={label}>
              <strong>
                {now === null
                  ? "– –"
                  : String(
                      mod
                        ? Math.floor(seconds / Number(unit)) % Number(mod)
                        : Math.floor(seconds / Number(unit)),
                    ).padStart(2, "0")}
              </strong>
              <small>{label}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
type Slide = (typeof offers)[number] & { mobile?: string };
export function Carousel({ slides }: { slides: Slide[] }) {
  const [index, setIndex] = useState(0);
  const [previous, setPrevious] = useState<number>();
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [focused, setFocused] = useState(false);
  const [visible, setVisible] = useState(false);
  const [inView, setInView] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const element = useRef<HTMLElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const touch = useRef<{ x: number; y: number } | undefined>(undefined);
  const interval = 6200;
  const clock = useRef({ index: -1, remaining: interval });
  const count = slides.length;
  const current = count ? index % count : 0;
  const playing =
    count > 1 && !paused && !hover && !focused && visible && inView && !reduced;

  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const syncVisibility = () => setVisible(!document.hidden);
    const syncMotion = () => setReduced(motion.matches);
    syncVisibility();
    syncMotion();
    document.addEventListener("visibilitychange", syncVisibility);
    motion.addEventListener("change", syncMotion);
    const observer =
      "IntersectionObserver" in window
        ? new IntersectionObserver(
            ([entry]) => setInView(entry.isIntersecting),
            { threshold: 0.1 },
          )
        : undefined;
    if (observer && element.current) observer.observe(element.current);
    else setInView(true);
    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", syncVisibility);
      motion.removeEventListener("change", syncMotion);
    };
  }, []);

  useEffect(() => {
    if (clock.current.index !== current)
      clock.current = { index: current, remaining: interval };
    if (!bar.current) return;
    const remaining = clock.current.remaining;
    const from = (interval - remaining) / interval;
    bar.current.style.transform = "scaleX(" + from + ")";
    if (!playing) return;
    const begun = performance.now();
    const paint = bar.current.animate?.(
      [{ transform: "scaleX(" + from + ")" }, { transform: "scaleX(1)" }],
      { duration: remaining, easing: "linear", fill: "forwards" },
    );
    const timer = setTimeout(() => {
      setPrevious(current);
      setIndex((current + 1) % count);
    }, remaining);
    return () => {
      clearTimeout(timer);
      paint?.cancel();
      if (clock.current.index === current)
        clock.current.remaining = Math.max(
          0,
          remaining - (performance.now() - begun),
        );
    };
  }, [playing, current, count]);

  if (!count) return null;
  const slide = slides[current];
  const last = previous == null ? null : slides[previous];
  function move(target: number) {
    const next = (target + count) % count;
    if (next === current) return;
    setPrevious(current);
    setIndex(next);
    setAnnouncement(
      "Offer " + (next + 1) + " of " + count + ": " + slides[next].title,
    );
  }
  return (
    <section
      ref={element}
      className="carousel featured-carousel"
      data-motion="reveal"
      aria-label="Featured offers"
      aria-roledescription="carousel"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
      onKeyDown={(e) => {
        if (count < 2 || (e.key !== "ArrowRight" && e.key !== "ArrowLeft"))
          return;
        e.preventDefault();
        move(current + (e.key === "ArrowRight" ? 1 : -1));
      }}
      onTouchStart={(e) => {
        const p = e.touches[0];
        if (p) touch.current = { x: p.clientX, y: p.clientY };
      }}
      onTouchCancel={() => {
        touch.current = undefined;
      }}
      onTouchEnd={(e) => {
        const origin = touch.current,
          p = e.changedTouches[0];
        touch.current = undefined;
        if (count < 2 || !origin || !p) return;
        const dx = p.clientX - origin.x,
          dy = p.clientY - origin.y;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4)
          move(current + (dx < 0 ? 1 : -1));
      }}
    >
      <span className="visually-hidden" role="status">
        {announcement}
      </span>
      <div className="offer-stage">
        {last && !reduced && (
          <picture className="offer-previous" aria-hidden="true">
            {last.mobile && (
              <source media="(max-width:600px)" srcSet={last.mobile} />
            )}
            <img src={last.image} alt="" />
          </picture>
        )}
        <div
          className="slide"
          key={current}
          aria-roledescription="slide"
          aria-label={count > 1 ? current + 1 + " of " + count : undefined}
        >
          <picture>
            {slide.mobile && (
              <source media="(max-width:600px)" srcSet={slide.mobile} />
            )}
            <img
              src={slide.image}
              alt=""
              loading="lazy"
              onLoad={(e) => (e.currentTarget.dataset.loaded = "true")}
            />
          </picture>
          <div className="slide-copy">
            <h3>{slide.title}</h3>
            <p>{slide.text}</p>
            <Link className="button" href={slide.href} data-magnetic>
              {slide.button}
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      </div>
      {count > 1 && (
        <div className="slide-controls">
          <div className="offer-pagination">
            <span aria-hidden="true">
              {String(current + 1).padStart(2, "0")} /{" "}
              {String(count).padStart(2, "0")}
            </span>
            <div className="dots">
              {slides.map((item, i) => (
                <button
                  type="button"
                  key={i}
                  onClick={() => move(i)}
                  aria-label={item.title}
                  aria-current={i === current ? "true" : undefined}
                />
              ))}
            </div>
          </div>
          <div className="offer-controls">
            <button
              type="button"
              className="icon"
              aria-label="Previous offer"
              onClick={() => move(current - 1)}
            >
              <ChevronLeft />
            </button>
            {!reduced && (
              <button
                type="button"
                className="icon"
                aria-label={paused ? "Play slideshow" : "Pause slideshow"}
                onClick={() => setPaused((p) => !p)}
              >
                {paused ? <Play size={17} /> : <Pause size={17} />}
              </button>
            )}
            <button
              type="button"
              className="icon"
              aria-label="Next offer"
              onClick={() => move(current + 1)}
            >
              <ChevronRight />
            </button>
          </div>
          {!reduced && (
            <div className="offer-progress" aria-hidden="true">
              <span ref={bar} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
export function PlatformCards() {
  return (
    <div className="platform-grid">
      <article className="platform-card ps5">
        <img
          src="/packages/platform-ps5.webp"
          width={414}
          height={231}
          alt=""
          loading="lazy"
          decoding="async"
        />
        <div>
          <Gamepad2 />
          <h3>PlayStation 5</h3>
          <p>GTA VI · DualSense · Solo play</p>
          <Link className="text-link" href="/pricing#ps5">
            View PS5 plans <ArrowRight size={16} />
          </Link>
        </div>
      </article>
      <article className="platform-card pc">
        <img
          src="/packages/platform-pc.webp"
          width={414}
          height={231}
          alt=""
          loading="lazy"
          decoding="async"
        />
        <div>
          <Monitor />
          <h3>PC Gaming</h3>
          <p>Minecraft · Survival & creative</p>
          <Link className="text-link" href="/pricing#pc">
            View PC plans <ArrowRight size={16} />
          </Link>
        </div>
      </article>
    </div>
  );
}

export function GiveawayCountdown({
  opens,
  closes,
}: {
  opens: string;
  closes: string;
}) {
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  if (now === undefined) return null;
  const start = Date.parse(opens),
    end = Date.parse(closes);
  if (now >= end) return <p>Giveaway entries are closed.</p>;
  const until = now < start ? start : end;
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return (
    <p className="accent">
      {now < start ? "Entries open in" : "Entries close in"}{" "}
      {Math.floor(left / 86400)}d {Math.floor(left / 3600) % 24}h{" "}
      {Math.floor(left / 60) % 60}m {left % 60}s
    </p>
  );
}
