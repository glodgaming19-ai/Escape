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
  Menu,
  Monitor,
  Pause,
  Play,
  X,
  Volume2,
  VolumeX,
} from "lucide-react";
import { offers, settings } from "../lib/content";
import { playArenaSound, soundEnabled } from "../lib/arena-sound";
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
    <Link className="brand" href="/" aria-label="Escape Gaming Arena home">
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
  const [sound, setSound] = useState(false);
  useEffect(() => setSound(soundEnabled()), []);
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
        <button
          className="icon sound-toggle"
          type="button"
          aria-pressed={sound}
          aria-label={sound ? "Mute payment sounds" : "Unmute payment sounds"}
          title={sound ? "Mute payment sounds" : "Unmute payment sounds"}
          onClick={() => {
            try {
              localStorage.setItem("escape-sound", sound ? "off" : "on");
              setSound(!sound);
              if (!sound) playArenaSound();
            } catch {}
          }}
        >
          {sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
        </button>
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
  return ["/book", "/track", "/pay-extension"].includes(path) ? null : (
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
  const [index, set] = useState(0);
  const [paused, pause] = useState(false);
  const [hover, setHover] = useState(false);
  const start = useRef<number | null>(null);
  const count = slides.length;
  useEffect(() => {
    if (
      paused ||
      hover ||
      count < 2 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const id = setInterval(() => set((i) => (i + 1) % count), 6000);
    return () => clearInterval(id);
  }, [paused, hover, count]);
  if (!count) return null;
  const slide = slides[index % count];
  function move(i: number) {
    pause(true);
    set((i + count) % count);
  }
  return (
    <div
      className="carousel"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onTouchStart={(e) => {
        start.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        if (start.current !== null) {
          const delta = e.changedTouches[0].clientX - start.current;
          if (Math.abs(delta) > 40) move(index + (delta < 0 ? 1 : -1));
          start.current = null;
        }
      }}
      onFocusCapture={() => setHover(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHover(false);
      }}
    >
      <div className="slide" key={slide.title}>
        <picture>
          {slide.mobile && (
            <source media="(max-width:600px)" srcSet={slide.mobile} />
          )}
          <img src={slide.image} alt="" loading="lazy" />
        </picture>
        <div className="slide-copy">
          <span className="eyebrow">FESTIVAL OFFER</span>
          <h3>{slide.title}</h3>
          <p>{slide.text}</p>
          <Link className="button" href={slide.href}>
            {slide.button}
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
      <div className="slide-controls">
        <div className="dots">
          {slides.map((item, i) => (
            <button
              key={i}
              onClick={() => move(i)}
              aria-label={item.title}
              aria-current={i === index ? "true" : undefined}
            />
          ))}
        </div>
        <div>
          <button
            className="icon"
            aria-label="Previous offer"
            onClick={() => move(index - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            className="icon"
            aria-label={paused ? "Play slideshow" : "Pause slideshow"}
            onClick={() => pause(!paused)}
          >
            {paused ? <Play size={17} /> : <Pause size={17} />}
          </button>
          <button
            className="icon"
            aria-label="Next offer"
            onClick={() => move(index + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
    </div>
  );
}
export function PlatformCards() {
  return (
    <div className="platform-grid">
      <article className="platform-card ps5">
        <img
          src="/hero-mobile.webp"
          width={760}
          height={851}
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
          src="/pc.webp"
          width={768}
          height={341}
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
