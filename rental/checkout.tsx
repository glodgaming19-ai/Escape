"use client";
import { useState, useEffect, useRef, FormEvent } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  ChevronRight,
  Download,
  Bookmark,
  ArrowLeft,
} from "lucide-react";
import {
  api,
  Shop,
  stamp,
  ist,
  split,
  day,
  money,
  dateKey,
  requestStatus,
  supportTopics,
  feedbackAreas,
  publicTopics,
  stages,
  ended,
} from "./catalog";
import { charge, balance, Price } from "./ledger";
import { claimPaymentSilence } from "../components/arena-audio";
import { Upi } from "./upi";
import { Policies, useTime } from "./shop";
type Access = { id: string; token: string };
const link = (a: Access) => "/track#" + a.id + "." + a.token;
function PrivateLink({ access }: { access: Access }) {
  const [copied, set] = useState(false);
  return (
    <article className="panel">
      <h3>Save your private link</h3>
      <p>
        Keep this link to view updates. Anyone with it can access your request.
      </p>
      <input
        aria-label="Private link"
        readOnly
        onFocus={(e) => e.target.select()}
        value={location.origin + link(access)}
      />
      <div className="row">
        <button
          className="btn ghost"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                location.origin + link(access),
              );
              set(true);
            } catch {
              alert("Select and copy the private link.");
            }
          }}
        >
          <Copy size={16} />
          {copied ? "Copied" : "Copy link"}
        </button>
        <a href={link(access)}>
          {access.id.startsWith("ESC-ASK-") ? "Track reply ↗" : "Track Order ↗"}
        </a>
      </div>
    </article>
  );
}
export function Support({
  access,
  waiting,
  feedbackOnly = false,
}: {
  feedbackOnly?: boolean;
  access?: Access;
  waiting?: { product: string; days: number; dates: string[] };
}) {
  const [topic, set] = useState(
      feedbackOnly ? "Feedback" : waiting ? "Waitlist" : "Support",
    ),
    [msg, show] = useState(""),
    [result, save] = useState<Access>(),
    [busy, wait] = useState(false);
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("topic");
    if (
      !feedbackOnly &&
      !waiting &&
      !access &&
      t &&
      t !== "Waitlist" &&
      publicTopics.includes(t)
    )
      set(t);
  }, [access]);
  const feedback = topic === "Feedback";
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    show("");
    const form = new FormData(e.currentTarget);
    try {
      const r = await api("ask", {
        ...Object.fromEntries(form),
        ...access,
        ...(feedback ? { rating: Number(form.get("rating")) } : {}),
        topic,
        days: waiting?.days || Number(form.get("days") || 1),
        product: waiting?.product,
      });
      save(r);
      show(
        feedback
          ? "Thanks for your feedback. Save the link below to see our reply."
          : "Request sent. " +
              (topic === "Extension"
                ? "Additional charge on approval • " + money(r.amount)
                : "Check your private link for updates."),
      );
    } catch (e) {
      show((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return result ? (
    <>
      <p role="status">{msg}</p>
      <PrivateLink access={access || result} />
    </>
  ) : (
    <form method="post" className="panel stack" onSubmit={send}>
      {feedbackOnly ? null : waiting ? (
        <label>
          Request availability • {waiting.days} days
          <select name="desired" required>
            {waiting.dates.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <small>
            We’ll contact you if stock opens up. This does not reserve
            equipment.
          </small>
        </label>
      ) : (
        <label>
          What do you need?
          <select value={topic} onChange={(e) => set(e.target.value)}>
            {(access ? supportTopics : publicTopics)
              .filter((v) => v !== "Waitlist")
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
        </label>
      )}
      {feedback && (
        <>
          <fieldset className="score">
            <legend>How was your experience?</legend>
            <div>
              {["Poor", "Fair", "Okay", "Good", "Excellent"].map((label, i) => (
                <label key={label}>
                  <input type="radio" required name="rating" value={i + 1} />
                  <span>{i + 1}</span>
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
          <label>
            What’s this about?
            <select name="area" required defaultValue="">
              <option disabled value="">
                Choose a topic
              </option>
              {feedbackAreas.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
          <small>
            Only you and authorised staff can read this through Escape. Keep
            your tracking link private.
          </small>
        </>
      )}
      {!access && (
        <div className="two">
          <label>
            Name
            <input required name="name" maxLength={100} />
          </label>
          <label>
            Email
            <input required name="email" type="email" />
          </label>
        </div>
      )}
      {topic === "Extension" && (
        <label>
          Additional days
          <input type="number" name="days" min="1" max="6" defaultValue="1" />
        </label>
      )}
      <label>
        {feedback
          ? "What worked well or could be better?"
          : "Request details and preferred dates"}
        <textarea
          name="details"
          required
          minLength={3}
          maxLength={1200}
          placeholder="Tell us what you need. Please leave out private identity or payment details."
        />
      </label>
      <button className="btn" disabled={busy}>
        {feedback ? "Send feedback" : "Send enquiry"} <ArrowRight size={16} />
      </button>
      <span role="alert">{msg}</span>
    </form>
  );
}
export function Breakdown({ q }: { q: Price }) {
  return (
    <div className="sums">
      {Object.entries({
        Rental: q.base,
        "Add-ons": q.extras,
        "Additional games": q.games,
        Discount: -q.discount,
        Delivery: 0,
        "Return collection": 0,
        "Refundable deposit": q.deposit,
        "Total payable": charge(q) + q.deposit,
      }).map(([k, v]) => (
        <div key={k}>
          <span>{k}</span>
          <b>{money(v)}</b>
        </div>
      ))}
    </div>
  );
}
type Slot = {
  date: string;
  times: number[];
  reserved: boolean;
  status: string;
  outside: boolean;
};
export function Rental({ d, invite }: { d: Shop; invite?:string }) {
  const [monitor, requestMonitor] = useState(false),
    [games, requestGames] = useState("");
  const stages = [
    "Product",
    "Rental plan",
    "Handover",
    "Add-ons",
    "Details",
    "Review",
    "Payment",
    "Confirmation",
  ];
  const sending = useRef(false);
  const lastSubmission = useRef({ fingerprint: "", key: "" });
  const [reload, retry] = useState(0);
  const [recoverable, canRecover] = useState(false);
  useEffect(() => {
    try {
      canRecover(!!sessionStorage.getItem("escape-active"));
    } catch {}
  }, []);
  const [id, product] = useState(d.products[0]?.id),
    [days, choose] = useState(Math.min(3, d.settings.maxDays)),
    [img, setImg] = useState(0),
    [saved, save] = useState(false),
    [counts, count] = useState<Record<string, number>>({}),
    [code, type] = useState(""),
    [coupon, apply] = useState(""),
    [calendar, load] = useState<{
      automatic?: boolean;
      closed: string;
      dates: Slot[];
      quote: Price;
      extras: Record<number, Record<string, number>>;
      reason: string;
      waitlist: boolean;
    }>(),
    [start, select] = useState(0),
    [date, setDate] = useState(""),
    [msg, show] = useState(""),
    [error, fail] = useState(""),
    [step, go] = useState(0),
    [eligible, allow] = useState(false),
    [busy, wait] = useState(false),
    [access, done] = useState<Access>(),
    [month, pick] = useState(d.settings.earliest.slice(0, 7));
  const [challenge, setChallenge] = useState<{email:string; nonce:string}>();
  const [mailCode, setMailCode] = useState("");
  const [customer, edit] = useState<Record<string, string>>({});
  const p = d.products.find((v) => v.id === id),
    s = d.settings,
    now = useTime();
  useEffect(() => {
    if (step === 6 && !access) return claimPaymentSilence();
  }, [step, access]);
  const selection = {
    product: id,
    days,
    addons: Object.entries(counts)
      .filter(([, n]) => n)
      .map(([id, count]) => ({ id, count })),
    coupon,
  };
  const query = JSON.stringify({ product: id, days, coupon, invite });
  useEffect(() => {
    const args = new URLSearchParams(location.search);
    if (d.products.some((x) => x.id === args.get("product")))
      product(args.get("product")!);
    choose(
      Math.min(
        s.maxDays,
        Math.max(1, Math.trunc(Number(args.get("days")) || 3)),
      ),
    );
  }, [d.products, s.maxDays]);
  useEffect(() => {
    if (!d.online || !id || access) return;
    const controller = new AbortController();
    let live = true;
    load(undefined);
    fail("");
    api("calendar", JSON.parse(query), controller.signal)
      .then((r) => {
        if (!live) return;
        load(r);
        const first = r.dates.find((v: Slot) => v.times.length);
        if (first && !start && !date) pick(first.date.slice(0, 7));
        if (start && !r.dates.some((v: Slot) => v.times.includes(start))) {
          select(0);
          setDate("");
          count({});
          go(2);
          show(r.closed || "Availability changed. Choose a new handover.");
        }
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      controller.abort();
      live = false;
    };
  }, [query, d.online, id, access, reload]);
  // Recheck closed campaigns and held stock while the date picker is visible.
  useEffect(() => {
    if (step !== 2 || access || !d.online) return;
    const update = () => {
      if (!document.hidden) retry((v) => v + 1);
    };
    const timer = window.setInterval(update, 60000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [step, access, d.online]);
  if (!p)
    return (
      <div>
        <h2>New equipment coming soon</h2>
        <a href="/contact">Contact us</a>
      </div>
    );
  if (access)
    return (
      <>
        <div className="kicker confirmed">
          <Check /> 8 / 8 · Request submitted
        </div>
        <h2>Rental request received</h2>
        <b>{access.id}</b>
        <p>Check your current approval and payment status below.</p>
        <PrivateLink access={access} />
        <Track initial={access} />
      </>
    );
  const plan = p.plans[days - 1],
    savings = p.plans[0].price * days - plan.price,
    images = split(p.images),
    url = "/rent?product=" + id + "&days=" + days;
  const extras = d.addons.reduce(
    (v, a) => v + (counts[a.id] || 0) * a.price * days,
    0,
  );
  const q = {
    base: plan.price,
    extras,
    deposit: p.deposit,
    discount: calendar?.quote.discount || 0,
    games: 0,
  };
  const available = now && d.online && calendar && !calendar.closed;
  const dates = calendar?.dates.filter((x) => x.date.startsWith(month)) || [];
  const change = (n: number) => {
    select(0);
    setDate("");
    count({});
    choose(n);
    save(false);
    show("");
  };
  const reset = (n: number) => {
    go(n);
    show("");
    requestAnimationFrame(() =>
      document.getElementById("stepHeading")?.focus(),
    );
  };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (sending.current) return;
    sending.current = true;
    show("");
    wait(true);
    try {
      if (step === 4) {
        if (!eligible) {
          const a = await api("area", {
            query: customer.locality,
            pin: customer.pin,
          });
          if (!a.eligible)
            throw Error(
              "Delivery needs confirmation for this PIN and locality. Contact us for help.",
            );
          allow(true);
        } else reset(5);
      } else if (step === 5) {
        reset(6);
      } else {
        const body = {
          ...selection,
          monitor,
          gamesRequested: games,
          customer,
          start,
          version: d.version,
          expected: charge(q) + q.deposit,
          adult: true,
          accepted: true,
        };
        const digest = Array.from(
          new Uint8Array(
            await crypto.subtle.digest(
              "SHA-256",
              new TextEncoder().encode(JSON.stringify(body)),
            ),
          ),
        ).join("-");
        const key = "escape-request-" + digest;
        if (lastSubmission.current.fingerprint !== key) {
          lastSubmission.current = {
            fingerprint: key,
            key: crypto.randomUUID(),
          };
          try {
            const previous = sessionStorage.getItem(key);
            if (previous) lastSubmission.current.key = previous;
            else sessionStorage.setItem(key, lastSubmission.current.key);
          } catch {
            // The in-memory key still protects retries when storage is disabled.
          }
        }
        const requestKey = lastSubmission.current.key;
        if (calendar?.automatic)
          try {
            sessionStorage.setItem(
              "escape-active",
              JSON.stringify({ requestKey, key }),
            );
          } catch {}
        const r = await api("order", {
          ...body,
          invite,
          requestKey,
          ...(calendar?.automatic ? {emailProof:{nonce:challenge?.nonce,code:mailCode}} : {}),
          paymentMode: calendar?.automatic ? "automatic" : "manual",
        });
        if (calendar?.automatic) {
          try {
            sessionStorage.setItem(
              "escape-active",
              JSON.stringify({ requestKey, key, id: r.id }),
            );
          } catch {}
          location.replace("/payment#" + r.id + "." + r.token);
          return;
        }
        // The private fragment survives a refresh without entering server logs.
        window.history.replaceState(
          null,
          "",
          "/confirmation#" + r.id + "." + r.token,
        );
        done(r);
        window.scrollTo(0, 0);
      }
    } catch (e) {
      show((e as Error).message);
    } finally {
      sending.current = false;
      wait(false);
    }
  }
  const fields = (list: string[][]) => (
    <div className="two">
      {list.map(([k, label]) => (
        <label key={k}>
          {label}
          <input
            value={customer[k] || ""}
            onChange={(e) => {
              if (["pin", "locality"].includes(k)) allow(false);
              edit({ ...customer, [k]: e.target.value });
            }}
            type={k === "email" ? "email" : "text"}
            required={!["instructions", "instagram"].includes(k)}
            pattern={
              k === "pin"
                ? "[1-9][0-9]{5}"
                : k === "phone"
                  ? "[6-9][0-9]{9}"
                  : undefined
            }
            maxLength={k === "address" ? 300 : 100}
            minLength={k === "address" ? 6 : 1}
          />
        </label>
      ))}
    </div>
  );
  return (
    <section id="plans" className="checkoutFlow">
      {!step && recoverable && (
        <a className="icon" href="/payment">
          Resume or check previous payment ↗
        </a>
      )}
      <ol className="progress">
        {stages.map((name, i) => (
          <li
            key={name}
            aria-current={step === i ? "step" : undefined}
            className={i <= step ? "done" : ""}
          >
            {i + 1} {name}
          </li>
        ))}
      </ol>
      <h2 id="stepHeading" tabIndex={-1}>
        {stages[step]}
      </h2>
      {!!step && step < 4 && (
        <button className="icon" onClick={() => reset(step - 1)}>
          <ArrowLeft size={16} /> Back
        </button>
      )}
      {msg && step < 4 && <p role="alert">{msg}</p>}
      <div className="orderlayout">
        <div className="stack">
          {!step && (
            <>
              {d.products.length > 1 && (
                <label>
                  Choose product
                  <select
                    value={id}
                    onChange={(e) => {
                      change(days);
                      product(e.target.value);
                      count({});
                      setImg(0);
                      save(false);
                    }}
                  >
                    {d.products.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="product panel">
                <div>
                  <img
                    className="productshot"
                    key={img}
                    src={images[img]}
                    alt={p.name}
                  />
                  <div className="row thumbs">
                    {images.map((a, i) => (
                      <button
                        key={i}
                        onClick={() => setImg(i)}
                        aria-pressed={i === img}
                      >
                        <img src={a} alt={"View " + (i + 1)} />
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <h3>{p.name}</h3>
                  <p>{p.description}</p>
                  <p>{p.specs}</p>
                  <p>{p.conditions}</p>
                  {!invite && <p>Free delivery and collection in eligible areas.</p>}
                  <strong>
                    {calendar?.dates.some((t) => t.times.length)
                      ? "Slots available for " + days + (days===1?" day":" days")
                      : calendar?.reason ||
                        error ||
                        (d.online ? "Checking stock…" : "Availability offline")}
                  </strong>
                  <br />
                  <a href="/policies">Rental policies ↗</a>
                </div>
              </div>
            </>
          )}
          {step === 1 && (
            <div>
              <div className="plans">
                {p.plans.slice(0, s.maxDays).map((x, i) => (
                  <button
                    key={i}
                    aria-pressed={days === i + 1}
                    onClick={() => change(i + 1)}
                  >
                    <b>
                      {i + 1} {i ? "days" : "day"}
                    </b>
                    <span>{money(Math.round(x.price / (i + 1)))}/day</span>
                    <strong>{money(x.price)}</strong>
                    <small>
                      {p.plans[0].price * (i + 1) > x.price
                        ? "Save " + money(p.plans[0].price * (i + 1) - x.price)
                        : "Base rate"}
                    </small>
                    {i === 6 &&
                    p.plans.every(
                      (a, j) => a.price / (j + 1) >= x.price / 7,
                    ) ? (
                      <small>Best value</small>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          )}
          {step === 3 && invite && <p>Test package · No add-ons or discounts.</p>}
          {step === 3 && !invite && (
            <div className="panel stack">
              <img
                className="extrasImage"
                src="/campaign6.webp"
                alt="Gaming monitor and DualSense controllers"
              />
              {!d.addons.some((a) => a.kind === "CONTROLLER") && (
                <p>
                  Extra controller • Currently unavailable. Continue with the
                  included controller.
                </p>
              )}
              {d.addons.map((a) => (
                <label key={a.id}>
                  {a.name} ·{" "}
                  {calendar?.extras[start]?.[a.id]
                    ? money(a.price) + "/day · "
                    : ""}
                  {calendar?.extras[start]?.[a.id] || 0} available
                  <select
                    disabled={!calendar?.extras[start]?.[a.id]}
                    value={counts[a.id] || 0}
                    onChange={(e) =>
                      count({ ...counts, [a.id]: +e.target.value })
                    }
                  >
                    {Array.from(
                      {
                        length: (calendar?.extras[start]?.[a.id] || 0) + 1,
                      },
                      (_, i) => (
                        <option key={i} value={i}>
                          {i} · {money(a.price * i * days)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
              ))}
              <button
                className="btn ghost"
                aria-pressed={monitor}
                onClick={() => requestMonitor(!monitor)}
              >
                {monitor ? "Remove monitor request" : "Request monitor"}
              </button>
              <label>
                Additional games • on enquiry
                <input
                  placeholder="Preferred titles"
                  maxLength={300}
                  value={games}
                  onChange={(e) => requestGames(e.target.value)}
                />
              </label>
              <p>
                Monitor and game requests go to staff when you submit. A quote
                and your approval are required before inclusion.
              </p>
              <button
                className="icon"
                onClick={() => {
                  count({});
                  requestGames("");
                  requestMonitor(false);
                  reset(4);
                }}
              >
                Skip add-ons
              </button>
              {error && <p role="alert">{error}</p>}
              <div className="row">
                <input
                  placeholder="Coupon code"
                  aria-label="Coupon"
                  value={code}
                  onChange={(e) => type(e.target.value)}
                />
                <button className="btn ghost" onClick={() => apply(code)}>
                  Apply
                </button>
                {coupon && (
                  <button
                    className="icon"
                    onClick={() => {
                      type("");
                      apply("");
                    }}
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="panel stack">
              <h3>Choose a handover date</h3>
              <p>
                One day is 24 hours. Delivery and collection times are in IST.
              </p>
              {(!d.online || calendar?.closed) && (
                <div className="notice">
                  {!d.online ? "Availability is offline." : calendar?.closed}{" "}
                  <a href="/contact">Contact support</a>
                </div>
              )}
              {error ? (
                <p role="alert">
                  {error}{" "}
                  <button
                    type="button"
                    className="icon"
                    onClick={() => retry((v) => v + 1)}
                  >
                    Retry
                  </button>
                </p>
              ) : !calendar && d.online ? (
                <div className="skeleton" />
              ) : calendar?.closed ? (
                <button
                  className="icon"
                  type="button"
                  onClick={() => retry((v) => v + 1)}
                >
                  Refresh availability
                </button>
              ) : (
                calendar && (
                  <>
                    <select
                      aria-label="Calendar month"
                      value={month}
                      onChange={(e) => {
                        pick(e.target.value);
                        select(0);
                        setDate("");
                      }}
                    >
                      {Array.from(
                        new Set(calendar.dates.map((t) => t.date.slice(0, 7))),
                      ).map((m) => (
                        <option key={m} value={m}>
                          {new Date(m + "-01").toLocaleString("en-IN", {
                            timeZone: "Asia/Kolkata",
                            month: "long",
                            year: "numeric",
                          })}
                        </option>
                      ))}
                    </select>
                    <div className="calendar">
                      {"SMTWTFS".split("").map((v, i) => (
                        <small key={i}>{v}</small>
                      ))}
                      {Array.from(
                        { length: new Date(month + "-01").getUTCDay() },
                        (_, i) => (
                          <span key={i} />
                        ),
                      )}
                      {Array.from(
                        {
                          length: new Date(
                            Date.UTC(+month.slice(0, 4), +month.slice(-2), 0),
                          ).getUTCDate(),
                        },
                        (_, i) => {
                          const key =
                              month + "-" + String(i + 1).padStart(2, "0"),
                            t = dates.find((a) => a.date === key);
                          return (
                            <button
                              key={key}
                              aria-description={
                                t?.status || "Outside rental period"
                              }
                              title={
                                key +
                                " • " +
                                (t?.status || "Outside rental period")
                              }
                              aria-pressed={date === key}
                              className={
                                !t || t.outside
                                  ? "outside"
                                  : date === key
                                    ? "selected"
                                    : start &&
                                        key > date &&
                                        key <= dateKey(start + days * day)
                                      ? "selected"
                                      : t?.reserved
                                        ? "reserved"
                                        : ""
                              }
                              disabled={!t?.times.length}
                              onClick={() => {
                                setDate(key);
                                select(0);
                              }}
                            >
                              {i + 1}
                            </button>
                          );
                        },
                      )}
                    </div>
                    <small>
                      White • Available &nbsp; Amber • Reserved &nbsp; Grey •
                      Unavailable · Dashed • Outside period · Cyan • Selected
                    </small>
                    {[
                      "Temporarily reserved",
                      "Fully booked",
                      "Maintenance",
                    ].map((status) => {
                      const matching = dates.filter(
                        (t) => t.date.startsWith(month) && t.status === status,
                      );
                      return matching.length ? (
                        <small key={status}>
                          {status} ·{" "}
                          {matching
                            .map((t) => Number(t.date.slice(-2)))
                            .join(", ")}
                        </small>
                      ) : null;
                    })}
                    <div className="row">
                      {dates
                        .find((x) => x.date === date)
                        ?.times.map((t) => (
                          <button
                            className="btn ghost"
                            key={t}
                            aria-pressed={t === start}
                            onClick={() => {
                              count({});
                              select(t);
                            }}
                          >
                            {new Date(t).toLocaleTimeString("en-IN", {
                              timeZone: "Asia/Kolkata",
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </button>
                        ))}
                    </div>
                    {calendar.reason && <p>{calendar.reason}</p>}
                    <button
                      type="button"
                      className="icon"
                      onClick={() => retry((v) => v + 1)}
                    >
                      Refresh availability
                    </button>
                    {calendar.waitlist && available && (
                      <Support
                        waiting={{
                          product: id,
                          days,
                          dates: calendar.dates
                            .filter(
                              (t) =>
                                !t.outside &&
                                split(s.handoverTimes).some(
                                  (h) => ist(t.date, h) > now,
                                ),
                            )
                            .map((t) => t.date),
                        }}
                      />
                    )}
                  </>
                )
              )}
            </div>
          )}
          {step >= 4 && (
            <form method="post" className="panel stack" onSubmit={submit}>
              <button
                type="button"
                className="icon"
                onClick={() => reset(step - 1)}
              >
                <ArrowLeft size={16} /> Back
              </button>
              {step === 4 ? (
                <>
                  <h3>Check free delivery</h3>
                  <p>{s.restrictions}</p>
                  {fields([
                    ["locality", "Locality"],
                    ["pin", "PIN code"],
                  ])}
                  {eligible && (
                    <>
                      <strong>Eligible for free delivery and collection</strong>
                      {fields([
                        ["address", "Delivery address"],
                        ["name", "Full name"],
                        ["phone", "Mobile number (10 digits)"],
                        ["email", "Email"],
                        ["instagram", "Instagram (optional)"],
                        ["instructions", "Delivery notes (optional)"],
                      ])}
                    </>
                  )}
                  <button className="btn" disabled={busy}>
                    {eligible ? "Review order" : "Check eligibility"}{" "}
                    <ChevronRight />
                  </button>
                  <a href="/contact?topic=Delivery%20area">Delivery enquiry</a>
                </>
              ) : (
                <>
                  {step === 5 ? (
                    <>
                      <img
                        className="extrasImage"
                        src={images[0]}
                        alt={p.name}
                      />
                      <h3>
                        {p.name} · {plan.name} · {days} × 24 hours
                      </h3>
                      <p>
                        {stamp(start)} → {stamp(start + day * days)} IST
                      </p>
                      <div className="row">
                        {stages.slice(0, 5).map((v, i) => (
                          <button
                            className="icon"
                            key={v}
                            type="button"
                            onClick={() => reset(i)}
                          >
                            Edit {v}
                          </button>
                        ))}
                      </div>
                      {(monitor || games) && (
                        <p>
                          Pending quote •{" "}
                          {[monitor && "Monitor", games]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                      <p>
                        {p.specs} · {p.conditions}
                      </p>
                      {selection.addons.map((a) => (
                        <p key={a.id}>
                          {a.count} ×{" "}
                          {d.addons.find((v) => v.id === a.id)?.name}
                        </p>
                      ))}
                      <p>
                        {customer.name} · {customer.email} · {customer.phone}
                        <br />
                        {customer.address}, {customer.locality} {customer.pin}
                      </p>
                      <Breakdown q={q} />
                      <button className="btn">
                        Continue to payment <ArrowRight />
                      </button>
                    </>
                  ) : (
                    <>
                      {calendar?.automatic ? (
                        <>
                          <h3>Secure UPI checkout</h3>
                          <p>{invite ? "One real ₹1 payment. No kit is reserved." : "We’ll hold this kit while you pay. The rental is confirmed after FamGateway verifies the exact total."}</p>
                          <Breakdown q={q} />
                          <p>Verify {customer.email} to receive your booking confirmation and receipt. {!invite && "Your dates are held only after you select Reserve & pay."}</p>
                          <button className="icon" type="button" disabled={busy} onClick={async()=>{
                            if(sending.current)return;
                            sending.current=true;
                            wait(true);
                            show("");
                            try {
                              const email=customer.email;
                              const {nonce}=await api("checkoutCode",{email,invite});
                              setChallenge({email,nonce});
                              setMailCode("");
                            } catch(e){show((e as Error).message);}
                            finally{wait(false);sending.current=false;}
                          }}>{challenge?.email===customer.email?"Resend code":"Send email code"}</button>
                          {challenge?.email===customer.email && <label>
                            Email code · valid for 10 minutes
                            <input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}"
                              required maxLength={6} value={mailCode} onChange={e=>setMailCode(e.target.value)}/>
                          </label>}
                        </>
                      ) : (
                        <>
                          <h3>Manual payment after review</h3>
                          <label className="check">
                            <input required type="checkbox" />I choose manual
                            review while online payments are offline.
                          </label>
                          <p>
                            We will verify your contact details and rental
                            charges before handover. There is no charge now.
                            Return the full kit on time. Extensions need
                            approval. Any damage deduction requires a documented
                            review.
                          </p>
                        </>
                      )}
                      {!!q.deposit && (
                        <p>Deposit refund timeline • {s.refundTimeline}</p>
                      )}
                      <Policies d={d} />
                      <label className="check">
                        <input type="checkbox" required />I am an eligible adult
                        renter or guardian and will follow game age
                        restrictions.
                      </label>
                      <label className="check">
                        <input type="checkbox" required />I accept the complete
                        rental agreement and policies above.
                      </label>
                      <button
                        className="btn"
                        disabled={busy || !available || !calendar || !start || (calendar.automatic && (challenge?.email!==customer.email || mailCode.length!==6))}
                      >
                        {calendar?.automatic
                          ? "Reserve & pay " + money(charge(q) + q.deposit)
                          : "Submit rental request"}{" "}
                        <ArrowRight />
                      </button>
                    </>
                  )}
                </>
              )}
              <div role="alert">{msg}</div>
              {step === 6 && calendar?.automatic && msg && (
                <a href="/payment">Recover a previous checkout</a>
              )}
            </form>
          )}
        </div>
        <aside className="summary panel">
          <div className="kicker">Your rental</div>
          <h3>{plan.name}</h3>
          <p>
            {days} × 24 hours · {money(Math.round(plan.price / days))}/day
          </p>
          {savings > 0 && <strong>Save {money(savings)} vs single days</strong>}
          {!!start && (
            <p>
              Delivery · {stamp(start)}
              <br />
              Return · {stamp(start + days * day)}
            </p>
          )}
          <Breakdown q={q} />
          {step < 4 && (
            <button
              className="btn"
              disabled={step >= 2 && (!available || !calendar || !start)}
              onClick={() => reset(step + 1)}
            >
              Continue to {stages[step + 1]} <ArrowRight />
            </button>
          )}
          {!step && !invite && (
            <>
              <button
                className="icon"
                onClick={() => {
                  localStorage.setItem("escape-plan", url);
                  save(true);
                }}
              >
                <Bookmark size={16} />
                {saved ? "Plan saved" : "Save plan"}
              </button>
              <Saved />
            </>
          )}
        </aside>
      </div>
      {step < 4 && (
        <div className="mobileTotal">
          <b>{money(charge(q) + q.deposit)}</b>
          <button
            className="btn small"
            disabled={step >= 2 && (!available || !calendar || !start)}
            onClick={() => reset(step + 1)}
          >
            Continue to {stages[step + 1]}
          </button>
        </div>
      )}
    </section>
  );
}
function Saved() {
  const [url, set] = useState("");
  useEffect(() => {
    const r = localStorage.getItem("escape-plan");
    if (r?.startsWith("/rent?")) set(r);
  });
  return url ? <a href={url}>Open saved plan ↗</a> : null;
}
export function Documents({
  id,
  token,
  invoice,
  paid,
}: {
  id: string;
  token?: string;
  invoice: string;
  paid: boolean;
}) {
  const [msg, set] = useState("");
  async function download(kind: string) {
    const res = await fetch("/api/document", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, token, kind }),
    });
    if (!res.ok) {
      set("Document unavailable. Refresh and retry.");
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(await res.blob());
    a.download = id + "-" + kind + ".pdf";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  return (
    <div className="row">
      {[
        "Quotation",
        ...(invoice ? ["Invoice"] : []),
        ...(paid ? ["Receipt"] : []),
        "Agreement",
      ].map((kind) => (
        <button key={kind} className="icon" onClick={() => download(kind)}>
          <Download size={16} />
          {kind === "Quotation" ? "Order summary" : kind}
        </button>
      ))}
      {msg}
    </div>
  );
}
function Pass({ value }: { value: string }) {
  const [url, set] = useState("");
  useEffect(() => {
    import("qrcode").then((q) => q.toDataURL(value)).then(set);
  }, [value]);
  return (
    <div>
      <h3>Show this only to delivery staff</h3>
      {url && <img src={url} alt="Private handover pass" />}
      <p>{value}</p>
    </div>
  );
}
function FeedbackThread({
  ticket,
  access,
  refresh,
}: {
  ticket: any;
  access: Access;
  refresh: () => void;
}) {
  const [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <div className="stack">
      {ticket.thread?.length ? (
        ticket.thread.map(
          (m: { from: string; message: string; at: number }, i: number) => (
            <p key={i}>
              <b>
                {m.from} · {stamp(m.at)}
              </b>{" "}
              {m.message}
            </p>
          ),
        )
      ) : (
        <p>
          {ticket.response ||
            "Your message is with our team. Check this link for a reply."}
        </p>
      )}
      {ticket.topic === "Feedback" &&
        ["New", "Reviewing", "Awaiting customer response"].includes(
          ticket.status,
        ) && (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              setError("");
              try {
                await api("followup", {
                  ...access,
                  ticket: ticket.id,
                  message,
                });
                setMessage("");
                refresh();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Follow-up message
              <textarea
                required
                minLength={2}
                maxLength={1200}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </label>
            <button disabled={busy} className="btn">
              Send follow-up
            </button>
            <span role="alert">{error}</span>
          </form>
        )}
    </div>
  );
}
export function Track({ initial }: { initial?: Access }) {
  const [a, set] = useState<Access | undefined>(initial),
    [o, load] = useState<any>(),
    [msg, show] = useState(""),
    now = useTime();
  useEffect(() => {
    function read() {
      if (!initial && location.hash) {
        const [id, token] = location.hash.slice(1).split(".");
        if (id && token) {
          load(undefined);
          set({ id, token });
        }
      }
    }
    read();
    if (!initial && !location.hash && location.pathname === "/payment") {
      try {
        const saved = JSON.parse(
          sessionStorage.getItem("escape-active") || "null",
        );
        if (saved?.requestKey)
          api("resume", { requestKey: saved.requestKey })
            .then((v) => {
              if (!location.hash) {
                location.hash = v.id + "." + v.token;
                set(v);
              }
            })
            .catch(() =>
              show("Open your saved private link to check your payment."),
            );
      } catch {}
    }
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [initial]);
  useEffect(() => {
    if (!a) return;
    let live = true;
    const refresh = () =>
      api("track", a)
        .then((v) => {
          if (live) {
            load(v);
            show("");
          }
        })
        .catch((e) => {
          if (live) show(e.message);
        });
    refresh();
    const t = setInterval(refresh, 20000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [a]);
  if (!o || !a)
    return (
      <div>
        <h2>Track order</h2>
        <form
          className="panel stack"
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            const [id, token] = String(f.get("id"))
              .split("#")
              .pop()!
              .split(".");
            set({ id, token: token || String(f.get("key")) });
          }}
        >
          <label>
            Order reference or private link
            <input name="id" required />
          </label>
          <label>
            Private access key (if using reference)
            <input type="password" name="key" />
          </label>
          <button className="btn">View updates</button>
          <span>{msg}</span>
        </form>
      </div>
    );
  if (o.topic)
    return (
      <div>
        <h2>{o.topic}</h2>
        <p>
          {o.id} · {requestStatus(o)}
        </p>
        <FeedbackThread
          key={o.id}
          ticket={o}
          access={a}
          refresh={() => set({ ...a })}
        />
        {!!o.amount && <p>{money(o.amount)}</p>}
      </div>
    );
  const b = balance(o);
  return (
    <section className="stack">
      <div className="kicker">{o.id}</div>
      <h2>
        {o.gateway && o.status === "Pending Approval"
          ? "Complete payment"
          : o.status}
      </h2>
      <p>{msg}</p>
      <div className={o.gateway ? "two paymentLayout" : "stack"}>
        <article className="panel stack">
          <h3>{o.title}</h3>
          <b>
            {o.plan} · {o.days} {o.days === 1 ? "day" : "days"}
          </b>
          <p>{o.items.concat(o.additionalTitles).join(" · ")}</p>
          <p>
            Free doorstep delivery · {o.locality}
            <br />
            {stamp(o.start)} → {stamp(o.end)} IST
          </p>
          {!!o.expires && o.expires > now && !ended.includes(o.status) && (
            <p>
              Temporary hold until {stamp(o.expires)}.{" "}
              {o.gateway
                ? "Payment verification required."
                : "Approval required."}
            </p>
          )}
          {stages.indexOf(o.status) >= 7 && stages.indexOf(o.status) <= 10 && (
            <strong>
              {now > o.end
                ? "Return overdue"
                : Math.ceil((o.end - now) / 60000) + " minutes remaining"}
            </strong>
          )}
          <Breakdown q={o} />
          <h3>
            {["Cancelled", "Rejected", "Expired"].includes(o.status) &&
            !b.revenue &&
            !b.held &&
            b.status === "Unpaid"
              ? o.gateway
                ? "Check payment status above"
                : "Payment cancelled"
              : b.status}
          </h3>
          <p>{o.instructions}</p>
          <p>
            Rental balance {money(b.due)} · Deposit held {money(b.held)}
          </p>
          {o.payments.map((p: any, i: number) => (
            <small key={i}>
              {stamp(p.at)} · {p.type} · {money(p.amount)}{" "}
              {p.type === "Deduction" && p.evidence}
            </small>
          ))}
          {o.pass && <Pass value={o.pass} />}
          <Documents
            {...a}
            invoice={o.invoice}
            paid={o.payments.some((p: any) => p.verified)}
          />
        </article>
        {o.gateway && o.gateway.state !== "paid" && (
          <Upi
            key={a.id}
            id={a.id}
            token={a.token}
            initial={o.gateway}
            onChange={() => set({ ...a })}
          />
        )}
      </div>
      <div className={o.gateway ? "two" : "stack"}>
        {o.gateway && <PrivateLink access={a} />}
        <article className="panel">
          <h3>Order timeline</h3>
          {o.history.map((h: any, i: number) => (
            <div key={i} className="event">
              <b>{h.event}</b>
              <small>{stamp(h.at)}</small>
            </div>
          ))}
          {!ended.includes(o.status) &&
            (!o.gateway || o.gateway.state === "paid") && (
              <p>Next • {stages[stages.indexOf(o.status) + 1]}</p>
            )}
        </article>
      </div>
      {o.requests.map((r: any) => (
        <div className="panel" key={r.id}>
          {r.topic} · {requestStatus(r)} {r.amount ? money(r.amount) : ""}
          <FeedbackThread ticket={r} access={a} refresh={() => set({ ...a })} />
        </div>
      ))}
      <h3>Order support</h3>
      <Support access={a} />
    </section>
  );
}
