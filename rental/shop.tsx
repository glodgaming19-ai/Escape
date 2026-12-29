"use client";
import { useState, useEffect, useRef, ReactNode } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Truck,
  CalendarDays,
  ShieldCheck,
  Menu,
  X,
  Pause,
  Play,
  MapPin,
  Gamepad2,
  Instagram,
  Check,
  PackageCheck,
  RotateCcw,
  Plus,
} from "lucide-react";
import {
  api,
  Shop,
  day,
  ist,
  money,
  policyNames,
  policyPaths,
  split,
  stamp,
  active,
} from "./catalog";
import { Vitals } from "./vitals";
import { ArenaAudio } from "../components/arena-audio";
import { playArenaSound } from "../lib/arena-sound";
import dynamic from "next/dynamic";
const Rental = dynamic(() => import("./checkout").then((m) => m.Rental), {
  loading: () => <div className="skeleton" aria-label="Loading rental plans" />,
});
const Support = dynamic(() => import("./checkout").then((m) => m.Support));
const Track = dynamic(() => import("./checkout").then((m) => m.Track), {
  loading: () => (
    <div className="skeleton" aria-label="Loading order history" />
  ),
});
const nav = [
  ["/", "Home"],
  ["/rentals", "Explore"],
  ["/offers", "Offers"],

  ["/guide", "How It Works"],
  ["/track", "Track Order"],
  ["/contact", "Contact"],
];
function accepting(d: Shop) {
  const s = d.settings;
  return Boolean(d.online && !s.paused && !s.maintenance && s.gtaVerified &&
    s.deliveryEnabled && s.policiesApproved && (s.manualFallback || d.automatic) &&
    d.products.length);
}
function Header({ page, ready }: { page: string; ready: boolean }) {
  const [open, set] = useState(false);
  return (
    <header>
      <div className="shell bar">
        <a href="/" aria-label="Escape Gaming Arena">
          <img width="78" src="/escape-logo.webp" alt="Escape Gaming Arena" />
        </a>
        <nav className={open ? "shown" : ""}>
          {nav.map(([url, name]) => (
            <a
              className={
                (url === "/" && page === "home") || url === "/" + page
                  ? "current"
                  : ""
              }
              key={url}
              href={url}
            >
              {name}
            </a>
          ))}
        </nav>
        <div className="row">
          <ArenaAudio />
          <a className="btn small" href={ready ? "/rent" : "/plans"}>
            {ready ? "Rent Now" : "Plans"} <ArrowUpRight size={16} />
          </a>
          <button
            className="hamb icon"
            aria-label="Menu"
            aria-expanded={open}
            onClick={() => set(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>
    </header>
  );
}
export function useTime() {
  const [now, set] = useState(0);
  useEffect(() => {
    set(Date.now());
    const id = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
function campaignDates(d: Shop) {
  const fmt = (s: string) =>
    new Date(ist(s)).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "numeric",
      month: "short",
    });
  return fmt(d.settings.earliest) + " – " + fmt(d.settings.latestReturn);
}
function Countdown({ d }: { d: Shop }) {
  const time = useTime(),
    start = ist(d.settings.opens),
    end = ist(d.settings.closes) + day,
    remaining = Math.max(0, (time < start ? start : end) - time);
  return (
    <div className="clock">
      {time >= end ? (
        "Reservations closed"
      ) : d.settings.paused ||
        (!d.settings.manualFallback && !d.automatic) ||
        !d.settings.gtaVerified ||
        !d.settings.deliveryEnabled ||
        !d.settings.policiesApproved ? (
        <a href="/contact">Reservations paused · Contact us</a>
      ) : (
        <>
          <span>
            {time < start ? "Reservations open in" : "Orders close in"}
          </span>
          <div>
            {["Days", "Hrs", "Min", "Sec"].map((v, i) => (
              <b key={v}>
                {time
                  ? String(
                      Math.floor(remaining / [day, 3600000, 60000, 1000][i]) %
                        [9999, 24, 60, 60][i],
                    ).padStart(2, "0")
                  : "––"}
                <small>{v}</small>
              </b>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
function Hero({ d }: { d: Shop }) {
  const w = d.website,
    p = d.products[0];
  return (
    <section
      className="hero"
      onPointerMove={(e) => {
        if (e.pointerType === "mouse")
          e.currentTarget.style.setProperty(
            "--dx",
            (e.clientX / window.innerWidth - 0.5) * 14 + "px",
          );
      }}
    >
      <picture>
        <source media="(max-width:760px)" srcSet={w.mobileHero} />
        <img
          fetchPriority="high"
          alt="PlayStation 5 and DualSense in a home gaming setup"
          src={w.hero}
        />
      </picture>
      <div className="shell">
        <div className="copy">
          <div className="kicker">
            <i />
            {w.campaign} <span> / </span>
            {campaignDates(d)}
          </div>
          <h1>
            {d.settings.gtaVerified && p?.id === "PS5" ? (
              <>
                PS5 + GTA VI
                <br />
                <em>RENTAL BUNDLE</em>
              </>
            ) : [
                "DON'T BUY IT. RENT IT. GAME ON.",
                "YOUR NEXT GAMING UPGRADE. DELIVERED.",
              ].includes(w.headline) ? (
              <>
                YOUR NEXT
                <br />
                GAMING UPGRADE.
                <br />
                <em>DELIVERED.</em>
              </>
            ) : (
              w.headline
            )}
          </h1>
          <p>
            {w.intro ===
            "Experience next-generation gaming from the comfort of your home. Rent a PS5 with flexible packages and free doorstep delivery."
              ? "Free delivery and collection in eligible Pune areas. Each rental day gives you a full 24 hours."
              : w.intro}
          </p>
          {p && (
            <div className="from">
              {p.id} rentals from <strong>{money(p.plans[0].price)}</strong>
              <span>/day</span>
            </div>
          )}
          <div className="row actions">
            <a className="btn" href={accepting(d) ? "/rent" : "/plans"}>
              {accepting(d) ? "Rent Your PS5" : "View rental plans"} <ArrowRight size={19} />
            </a>
            <a className="btn ghost" href="#plans">
              Explore the kit
            </a>
          </div>
        </div>
        <Countdown d={d} />
      </div>
    </section>
  );
}
function Slides({ d }: { d: Shop }) {
  const time = useTime(),
    list = d.slides.filter((x) => !time || active(x.from, x.until, time)),
    [pos, set] = useState(0),
    [pause, toggle] = useState(false),
    touch = useRef(0);
  const n = list.length,
    idx = pos % n,
    s = list[idx],
    p = d.products[0];
  useEffect(() => {
    if (
      pause ||
      n < 2 ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const timer = setInterval(() => set((v) => (v + 1) % n), 6200);
    return () => clearInterval(timer);
  }, [pause, n]);
  function jump(i: number) {
    toggle(true);
    set((i + n) % n);
  }
  if (!s || !p)
    return (
      <p>
        There are no active offers. <a href="/plans">See rental plans</a>
      </p>
    );
  const redirect = !accepting(d) && /^\/(rent|book|booking|payment)([?#/]|$)/.test(s.url);
  return (
    <div
      className="slide panel"
      onTouchStart={(e) => (touch.current = e.touches[0].clientX)}
      onTouchEnd={(e) => {
        const x = e.changedTouches[0].clientX - touch.current;
        if (Math.abs(x) > 55) jump(idx + (x < 0 ? 1 : -1));
      }}
    >
      <picture key={s.id}>
        <source media="(max-width:650px)" srcSet={s.mobile} />
        <img loading="lazy" alt="" src={s.image} />
      </picture>
      <div>
        <div className="kicker">Featured offers &nbsp; / &nbsp; 0{idx + 1}</div>
        <h2>{s.title}</h2>
        <p>
          {(s.id === "2" && s.copy === "28 December – 5 January"
            ? "Rental dates · {window}"
            : s.id === "6" && s.copy.includes("₹250/day")
              ? "Check your dates for extra controllers. Monitors and games on enquiry."
              : s.copy
          )
            .replace("{window}", campaignDates(d))
            .replace("{daily}", money(p.plans[0].price))
            .replace("{week}", money(p.plans[6].price))
            .replace("{average}", money(Math.round(p.plans[6].price / 7)))}
        </p>
        <a className="btn" href={redirect ? "/plans" : s.url}>
          {redirect ? "View plans" : s.cta} <ArrowRight size={18} />
        </a>
        <div className="row controls">
          <button
            className="icon"
            aria-label="Previous"
            onClick={() => jump(idx - 1)}
          >
            <ChevronLeft />
          </button>
          {list.map((x, i) => (
            <button
              aria-label={"Offer " + (i + 1)}
              className={"dot " + (idx === i ? "active" : "")}
              key={x.id}
              onClick={() => jump(i)}
            />
          ))}
          <button
            className="icon"
            aria-label="Next"
            onClick={() => jump(idx + 1)}
          >
            <ChevronRight />
          </button>
          <button
            className="icon"
            aria-label={pause ? "Play" : "Pause"}
            onClick={() => toggle(!pause)}
          >
            {pause ? <Play size={16} /> : <Pause size={16} />}
          </button>
        </div>
      </div>
    </div>
  );
}
function Checker({ d }: { d: Shop }) {
  const [msg, set] = useState("");
  return (
    <section className="panel split" id="area">
      <div>
        <div className="kicker">
          <MapPin size={17} /> Pune, Maharashtra
        </div>
        <h2>100% free delivery & collection</h2>
        <p>
          For confirmed rentals in eligible areas. {d.settings.restrictions}
        </p>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const query = new FormData(e.currentTarget).get("area");
          set("Checking…");
          try {
            set(
              (await api("area", { query })).eligible
                ? "Eligible for free delivery. Confirm your locality and PIN at checkout."
                : "We need to confirm this area. Send a delivery enquiry.",
            );
          } catch {
            set("Delivery lookup unavailable. Please contact us.");
          }
        }}
      >
        <label>
          Check your PIN code or locality
          <input
            name="area"
            required
            maxLength={100}
            placeholder="Enter PIN code or locality"
            onChange={() => set("")}
          />
        </label>
        <button className="btn">
          Check Your Area <ArrowRight size={16} />
        </button>
        <p role="status">
          {msg} {msg && <a href="/contact?topic=Delivery%20area">Enquire</a>}
        </p>
      </form>
    </section>
  );
}
export function Policies({ d, index = -1 }: { d: Shop; index?: number }) {
  return (
    <div className="stack">
      <div className="kicker">Rental policies • Version {d.version}</div>
      {policyNames.map((name, i) =>
        index === i ? (
          <div key={name}>
            <h2>{name}</h2>
            <p>{d.policies[i]}</p>
            {i === 3 && <p>{d.settings.refundTimeline}</p>}
          </div>
        ) : (
          <details key={name}>
            <summary>
              {name} <Plus size={16} />
            </summary>
            <p>{d.policies[i]}</p>
            {i === 3 && <p>{d.settings.refundTimeline}</p>}
            <a href={"/" + policyPaths[i]} target="_blank">
              Open policy ↗
            </a>
          </details>
        ),
      )}
    </div>
  );
}
function Section({
  label,
  title,
  children,
}: {
  label: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <section>
      <div className="kicker">{label}</div>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
export function Store({ data: d, page }: { data: Shop; page: string }) {
  const [sticky, setSticky] = useState(false);
  const ready = accepting(d);
  const [trial,setTrial]=useState<{data:Shop;invite:string}>();
  const [trialError,setTrialError]=useState("");
  useEffect(()=>{
    if(page!=="rent" || !location.hash.startsWith("#test="))return;
    const invite=location.hash.slice(6);
    let live=true;
    api("privateShop",{invite}).then(data=>{if(live)setTrial({data,invite})})
      .catch(error=>{if(live)setTrialError(error.message)});
    return ()=>{live=false};
  },[page]);
  const home = page === "home",
    w = d.website,
    ig = "https://www.instagram.com/" + w.instagram + "/";
  useEffect(() => {
    const observer = new IntersectionObserver((entries) =>
      entries.forEach((e) => {
        if (e.isIntersecting) {
          e.target.classList.add("reveal");
          observer.unobserve(e.target);
        }
      }),
    );
    document
      .querySelectorAll("main section")
      .forEach((el) => observer.observe(el));
    const rentalButtons =
      document.querySelector(".hero .actions") ||
      document.querySelector("header");
    const visibility = new IntersectionObserver(([entry]) =>
      setSticky(!entry.isIntersecting && entry.boundingClientRect.top < 0),
    );
    if (rentalButtons) visibility.observe(rentalButtons);
    return () => {
      observer.disconnect();
      visibility.disconnect();
    };
  }, []);
  return (
    <div
      data-release="v21-public"
      onClick={(e) => {
        if ((e.target as Element).closest("button,a")) playArenaSound("tap");
      }}
    >
      <Vitals />
      <Header page={page} ready={ready} />
      {w.announcement && <div className="notice">{w.announcement}</div>}
      {d.settings.maintenance &&
      ![
        "track",
        "confirmation",
        "payment",
        "contact",
        "feedback",
        "policies",
        ...policyPaths,
      ].includes(page) ? (
        <main className="shell">
          <h1>Rentals are paused</h1>
          <a href="/track">Track an existing order</a>
        </main>
      ) : (
        <>
          {home && (
            <>
              <Hero d={d} />
              <div className="benefits">
                <div className="shell">
                  {[
                    [Truck, "Free delivery", "In eligible Pune areas"],
                    [CalendarDays, "1–7 day rentals", "24 hours per day"],
                    [
                      ShieldCheck,
                      "Quality checked",
                      "Inspected before dispatch",
                    ],
                    [RotateCcw, "Free collection", "At your doorstep"],
                  ].map(([Icon, a, b]: any) => (
                    <div key={a}>
                      <Icon />
                      <div>
                        <b>{a}</b>
                        <small>{b}</small>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
          <main className="shell stack">
            {trialError && <p role="alert">{trialError}</p>}
            {trial && page==="rent" && <>
              <strong className="notice">Private test · Real ₹1 payment · No equipment, delivery or collection. All dates are illustrative.</strong>
              <Rental d={trial.data} invite={trial.invite}/>
            </>}
            {!trial && !ready && ["rent", "plans", "rentals"].includes(page) && (
              <section className="panel end" data-booking="paused">
                <div className="kicker">Escape Gaming Arena · Pune</div>
                <h2>Reservations are paused</h2>
                <p>Browse rental plans or ask us when bookings will open. No payment is required.</p>
                <div className="row actions">
                  <a className="btn" href="/contact">Contact Escape <ArrowRight size={18} /></a>
                  <a href="/track">Track an existing order</a>
                </div>
              </section>
            )}
            {page === "rent" && !trial && ready && <Rental d={d} />}
            {(home || page === "offers") && <Slides d={d} />}
            {(home || page === "rentals" || page === "plans") && (
              <>
                <section id="plans" className="showcase stack">
                  {d.products.map((p) => (
                    <div className="split" key={p.id}>
                      <img
                        loading="lazy"
                        src={split(p.images)[0]}
                        alt={p.name}
                      />
                      <div>
                        <div className="kicker">Inside the box</div>
                        <h2>{p.name}</h2>
                        <p>{p.specs}</p>
                        <p>{p.conditions}</p>
                        <div
                          className="prices"
                          style={
                            page === "plans"
                              ? {
                                  display: "grid",
                                  gridTemplateColumns:
                                    "repeat(auto-fit,minmax(min(140px,100%),1fr))",
                                }
                              : undefined
                          }
                        >
                          {p.plans.slice(0, d.settings.maxDays).map(
                            (plan, i) =>
                              (page === "plans" ||
                                [0, 2, d.settings.maxDays - 1].includes(i)) && (
                                <a
                                  key={i}
                                  href={
                                    !ready ? "/contact" : "/rent?product=" + p.id + "&days=" + (i + 1)
                                  }
                                >
                                  {i + 1} {i ? "days" : "day"}
                                  <strong>{money(plan.price)}</strong>
                                  {page === "plans" && (
                                    <small>
                                      {money(Math.round(plan.price / (i + 1)))}
                                      /day
                                      {p.plans[0].price * (i + 1) >
                                        plan.price &&
                                        " · Save " +
                                          money(
                                            p.plans[0].price * (i + 1) -
                                              plan.price,
                                          )}
                                    </small>
                                  )}
                                </a>
                              ),
                          )}
                        </div>
                        <a className="btn" href={ready ? "/rent?product=" + p.id : "/contact"}>
                          {ready ? "Choose this kit" : "Ask about this kit"} <ArrowRight size={18} />
                        </a>
                      </div>
                    </div>
                  ))}
                </section>
                {ready && <Checker d={d} />}
              </>
            )}
            {(home || page === "guide") && (
              <>
                <Section label="Doorstep rentals" title="How renting works">
                  <div className="grid">
                    {[
                      "Choose your kit",
                      "Confirm your order",
                      "Play, then return",
                    ].map((v, i) => (
                      <article className="panel" key={i}>
                        <div className="kicker">0{i + 1} /</div>
                        <h3>{v}</h3>
                        <p>
                          {
                            [
                              "Select dates and add-ons. Check your area and submit a request.",
                              d.automatic
                                ? "Pay the quoted total through UPI. Track Order shows confirmation once the payment is verified."
                                : "We review availability and verify contact details. Follow the payment instructions in Track Order after approval.",
                              "Check the equipment with our team and show your private handover pass. We collect the kit when your rental ends.",
                            ][i]
                          }
                        </p>
                      </article>
                    ))}
                  </div>
                </Section>
              </>
            )}
            {(home || page === "addons") && (
              <section className="split panel">
                <img
                  loading="lazy"
                  src="/promo6.webp"
                  alt="Two DualSense controllers"
                />
                <div>
                  <div className="kicker">Accessories & games</div>
                  <h2>Make your rental yours</h2>
                  {d.addons.map((a) => (
                    <p key={a.id}>
                      {a.name} · Select dates to check price and availability
                    </p>
                  ))}
                  <p>
                    Ask about extra controllers, monitors, game titles and
                    custom bundles. We’ll check availability before quoting.
                  </p>
                  <a
                    className="btn ghost"
                    href="/contact?topic=Game%20or%20accessory"
                  >
                    Request a quote <ArrowUpRight size={18} />
                  </a>
                </div>
              </section>
            )}
            {(home || page === "guide" || page === "faq") && (
              <>
                {page === "guide" && (
                  <Section label="Equipment care" title="Checked at both ends">
                    <p>
                      We document console and controller function, cables,
                      included games and existing marks before delivery. At
                      collection we compare the same checklist. Normal wear is
                      excluded from damage charges.
                    </p>
                  </Section>
                )}
                <Section
                  label="Need to know"
                  title="Frequently asked questions"
                >
                  {w.faq.map((f) => (
                    <details key={f.question}>
                      <summary>
                        {f.question}
                        <Plus size={18} />
                      </summary>
                      <p>{f.answer}</p>
                    </details>
                  ))}
                </Section>
              </>
            )}
            {["track", "confirmation", "payment"].includes(page) && <Track />}
            {page === "feedback" && (
              <section className="feedbackPage">
                <div className="stack">
                  <div className="kicker">Escape • Player feedback</div>
                  <h1>How did we do?</h1>
                  <p>
                    Tell us about your rental or a part of the website you’d
                    like us to improve. Your comments stay private.
                  </p>
                  <a href="/track">
                    Track an order or share rental feedback{" "}
                    <ArrowUpRight size={16} />
                  </a>
                  <a href="/contact">
                    Contact support <ArrowUpRight size={16} />
                  </a>
                </div>
                <Support feedbackOnly />
              </section>
            )}
            {page === "contact" && (
              <Section label="Pune, Maharashtra" title="Talk to Escape">
                <p>
                  {w.contact} <a href={ig}>@{w.instagram}</a>
                </p>
                <p>
                  Have a suggestion?{" "}
                  <a href="/feedback">
                    Share feedback <ArrowUpRight size={16} />
                  </a>
                </p>
                <Support />
              </Section>
            )}
            {["policies", ...policyPaths].includes(page) && (
              <Policies d={d} index={policyPaths.indexOf(page)} />
            )}
            {![
              "track",
              "confirmation",
              "payment",
              "contact",
              "feedback",
              "rent",
            ].includes(page) && (
              <div className="end panel">
                <h2>{ready ? "Ready to play?" : "Questions about rentals?"}</h2>
                <a className="btn" href={ready ? "/rent" : "/contact"}>
                  {ready ? "Rent Now" : "Contact Escape"} <ArrowRight />
                </a>
              </div>
            )}
          </main>
        </>
      )}
      <footer>
        <div className="shell row">
          <img width="84" src="/escape-logo.webp" alt="Escape" />
          <p>Escape Gaming Arena · Pune, Maharashtra</p>
          <a href="/policies">Rental policies</a>
          <a href="/contact">Support</a>
          <a href="/feedback">Feedback</a>
          <a href={ig}>
            <Instagram size={16} /> @{w.instagram}
          </a>
        </div>
      </footer>
      {sticky && ready &&
        !d.settings.maintenance &&
        ![
          "track",
          "confirmation",
          "payment",
          "contact",
          "feedback",
          "rent",
          "plans",
          "rentals",
        ].includes(page) && (
          <a className="btn sticky" href="/rent">
            Rent Now <ArrowRight />
          </a>
        )}
    </div>
  );
}
