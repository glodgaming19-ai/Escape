"use client";
import { useState, useEffect, FormEvent } from "react";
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
  active,
  stamp,
  ist,
  split,
  day,
  money,
  dateKey,
  supportTopics,
  stages,
  ended,
} from "./catalog";
import { charge, balance, Price } from "./ledger";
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
        <a href={link(access)}>Track Order ↗</a>
      </div>
    </article>
  );
}
export function Support({ access }: { access?: Access }) {
  const [topic, set] = useState(access ? "Support" : supportTopics[0]),
    [msg, show] = useState(""),
    [result, save] = useState<Access>(),
    [busy, wait] = useState(false);
  useEffect(() => {
    const t = new URLSearchParams(location.search).get("topic");
    if (!access && t && supportTopics.slice(0, 4).includes(t)) set(t);
  }, [access]);
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    wait(true);
    show("");
    const form = new FormData(e.currentTarget);
    try {
      const r = await api("ask", {
        ...Object.fromEntries(form),
        ...access,
        topic,
        days: Number(form.get("days") || 1),
      });
      save(r);
      show(
        "Request sent. " +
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
    <form className="panel stack" onSubmit={send}>
      <label>
        What do you need?
        <select value={topic} onChange={(e) => set(e.target.value)}>
          {supportTopics.slice(0, access ? undefined : 4).map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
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
        Request details and preferred dates
        <textarea
          name="details"
          required
          minLength={3}
          maxLength={1200}
          placeholder="Tell us what you need. Please leave out private identity or payment details."
        />
      </label>
      <button className="btn" disabled={busy}>
        Send enquiry <ArrowRight size={16} />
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
type Slot = { date: string; times: number[]; reserved: boolean };
export function Rental({ d, page }: { d: Shop; page: string }) {
  const [id, product] = useState(d.products[0]?.id),
    [days, choose] = useState(Math.min(3, d.settings.maxDays)),
    [img, setImg] = useState(0),
    [saved, save] = useState(false),
    [counts, count] = useState<Record<string, number>>({}),
    [code, type] = useState(""),
    [coupon, apply] = useState(""),
    [calendar, load] = useState<{ dates: Slot[]; quote: Price }>(),
    [start, select] = useState(0),
    [date, setDate] = useState(""),
    [msg, show] = useState(""),
    [error, fail] = useState(""),
    [step, go] = useState(0),
    [eligible, allow] = useState(false),
    [busy, wait] = useState(false),
    [access, done] = useState<Access>(),
    [month, pick] = useState(d.settings.earliest.slice(0, 7));
  const [customer, edit] = useState<Record<string, string>>({});
  const p = d.products.find((v) => v.id === id),
    s = d.settings,
    now = useTime(),
    checkout = page === "rent",
    short = page === "home";
  const selection = {
    product: id,
    days,
    addons: Object.entries(counts)
      .filter(([, n]) => n)
      .map(([id, count]) => ({ id, count })),
    coupon,
  };
  const query = JSON.stringify(selection);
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
    if (!d.online || !id || short) return;
    let live = true;
    load(undefined);
    fail("");
    select(0);
    setDate("");
    api("calendar", JSON.parse(query))
      .then((r) => {
        if (live) load(r);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [query, d.online, id, short]);
  if (!p)
    return (
      <div>
        <h2>New equipment coming soon</h2>
        <a href="/contact?topic=Waitlist">Join the waitlist</a>
      </div>
    );
  if (access)
    return (
      <>
        <div className="kicker">
          <Check /> Request submitted
        </div>
        <h2>Pending approval</h2>
        <p>No payment was taken. Your rental is subject to approval.</p>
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
  const q = calendar?.quote || {
    base: plan.price,
    extras,
    deposit: p.deposit,
    discount: 0,
    games: 0,
  };
  const available =
    now &&
    d.online &&
    !s.paused &&
    s.policiesApproved &&
    s.deliveryEnabled &&
    active(s.opens, s.closes, now);
  const dates = calendar?.dates.filter((x) => x.date.startsWith(month)) || [];
  const change = (n: number) => {
    choose(n);
    save(false);
    show("");
  };
  const reset = (n: number) => {
    go(n);
    show("");
    document.getElementById("plans")?.scrollIntoView();
  };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    show("");
    wait(true);
    try {
      if (step === 1) {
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
        } else reset(2);
      } else {
        const body = {
          ...selection,
          customer,
          start,
          version: d.version,
          expected: charge(q) + q.deposit,
          adult: true,
          accepted: true,
        };
        const r = await api("order", body);
        done(r);
        window.scrollTo(0, 0);
      }
    } catch (e) {
      show((e as Error).message);
    } finally {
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
    <section id="plans">
      <div className="kicker">
        {checkout
          ? "Rental request · Step " + (step + 1) + " / 3"
          : "The rental collection"}
      </div>
      <h2>
        {
          ["Choose your escape", "Delivery & contact", "Review your rental"][
            step
          ]
        }
      </h2>
      <div className={"orderlayout " + (short ? "compact" : "")}>
        <div className="stack">
          {!step && (
            <>
              {d.products.length > 1 && (
                <label>
                  Choose product
                  <select
                    value={id}
                    onChange={(e) => {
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
                  <a href="/policies">Rental policies ↗</a>
                </div>
              </div>
              <div className="panel">
                <div className="between">
                  <h3>Rental duration</h3>
                  <strong>
                    {days} {days === 1 ? "day" : "days"}
                  </strong>
                </div>
                <input
                  type="range"
                  min="1"
                  max={s.maxDays}
                  value={days}
                  aria-label="Rental days"
                  onChange={(e) => change(+e.target.value)}
                />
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
                      <span>{x.name}</span>
                      <strong>{money(x.price)}</strong>
                      {i === 2 ? (
                        <small>Recommended</small>
                      ) : i === 6 &&
                        p.plans.every(
                          (a, j) => a.price / (j + 1) >= x.price / 7,
                        ) ? (
                        <small>Best value</small>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
              {!short && (
                <>
                  <div className="panel stack">
                    <h3>Make your rental yours</h3>
                    {d.addons.map((a) => (
                      <label key={a.id}>
                        {a.name} · {money(a.price)}/day
                        <select
                          value={counts[a.id] || 0}
                          onChange={(e) =>
                            count({ ...counts, [a.id]: +e.target.value })
                          }
                        >
                          {Array.from(
                            {
                              length:
                                Math.max(
                                  0,
                                  a.quantity -
                                    split(p.kit).filter((v) => v === a.kind)
                                      .length,
                                ) + 1,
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
                    <a href="/contact?topic=Game%20or%20accessory">
                      Ask about games or accessories ↗
                    </a>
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
                  <div className="panel stack">
                    <h3>Choose a handover date</h3>
                    <p>
                      One day is 24 hours. Delivery and collection times are in
                      IST.
                    </p>
                    {!available && (
                      <div className="notice">
                        {!d.online
                          ? "Availability is offline."
                          : now < ist(s.opens)
                            ? "Requests open " + s.opens
                            : now >= ist(s.closes) + day
                              ? "This campaign has ended."
                              : "Requests are paused pending approval of service and equipment."}{" "}
                        <a href="/contact?topic=Waitlist">Join waitlist</a>
                      </div>
                    )}
                    {error ? (
                      <p role="alert">{error}</p>
                    ) : !calendar && d.online ? (
                      <div className="skeleton" />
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
                              new Set(
                                calendar.dates.map((t) => t.date.slice(0, 7)),
                              ),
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
                                  Date.UTC(
                                    +month.slice(0, 4),
                                    +month.slice(-2),
                                    0,
                                  ),
                                ).getUTCDate(),
                              },
                              (_, i) => {
                                const key =
                                    month +
                                    "-" +
                                    String(i + 1).padStart(2, "0"),
                                  t = dates.find((a) => a.date === key);
                                return (
                                  <button
                                    key={key}
                                    title={key}
                                    aria-pressed={date === key}
                                    className={
                                      start &&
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
                            White • Available &nbsp; Amber • Reserved &nbsp;
                            Grey • Unavailable
                          </small>
                          <div className="row">
                            {dates
                              .find((x) => x.date === date)
                              ?.times.map((t) => (
                                <button
                                  className="btn ghost"
                                  key={t}
                                  aria-pressed={t === start}
                                  onClick={() => select(t)}
                                >
                                  {new Date(t).toLocaleTimeString("en-IN", {
                                    timeZone: "Asia/Kolkata",
                                    hour: "numeric",
                                    minute: "2-digit",
                                  })}
                                </button>
                              ))}
                          </div>
                          {!calendar.dates.some((t) => t.times.length) && (
                            <p>
                              No complete kits available for this duration.{" "}
                              <a href="/contact?topic=Waitlist">
                                Join waitlist
                              </a>
                            </p>
                          )}
                        </>
                      )
                    )}
                  </div>
                </>
              )}
            </>
          )}
          {step > 0 && (
            <form className="panel stack" onSubmit={submit}>
              <button
                type="button"
                className="icon"
                onClick={() => reset(step - 1)}
              >
                <ArrowLeft size={16} /> Back
              </button>
              {step === 1 ? (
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
                  <h3>{p.name}</h3>
                  <p>
                    {p.specs} · {p.conditions}
                  </p>
                  {selection.addons.map((a) => (
                    <p key={a.id}>
                      {a.count} × {d.addons.find((v) => v.id === a.id)?.name}
                    </p>
                  ))}
                  <p>
                    {customer.name} · {customer.email} · {customer.phone}
                    <br />
                    {customer.address}, {customer.locality} {customer.pin}
                  </p>
                  <Breakdown q={q} />
                  <h3>Manual payment after review</h3>
                  <p>
                    We will verify your contact details and rental charges
                    before handover. There is no charge now. Return the full kit
                    on time. Extensions need approval. Any damage deduction
                    requires a documented review.
                  </p>
                  {!!q.deposit && (
                    <p>Deposit refund timeline • {s.refundTimeline}</p>
                  )}
                  <Policies d={d} />
                  <label className="check">
                    <input type="checkbox" required />I am an eligible adult
                    renter or guardian and will follow game age restrictions.
                  </label>
                  <label className="check">
                    <input type="checkbox" required />I accept the complete
                    rental agreement and policies above.
                  </label>
                  <button className="btn" disabled={busy}>
                    Submit rental request <ArrowRight />
                  </button>
                </>
              )}
              <div role="alert">{msg}</div>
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
          {short ? (
            <a className="btn" href={url}>
              Rent this kit <ArrowRight />
            </a>
          ) : (
            step === 0 &&
            (!available ? (
              <a href="/contact?topic=Waitlist" className="btn">
                Join waitlist <ArrowRight />
              </a>
            ) : (
              <button
                className="btn"
                disabled={!available || !start || !calendar}
                onClick={() => reset(1)}
              >
                Continue <ArrowRight />
              </button>
            ))
          )}
          {!step && (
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
      {checkout && !step && (
        <div className="mobileTotal">
          <b>{money(charge(q) + q.deposit)}</b>
          {!available ? (
            <a className="btn small" href="/contact?topic=Waitlist">
              Join waitlist
            </a>
          ) : (
            <button
              className="btn small"
              disabled={!start || !calendar}
              onClick={() => reset(1)}
            >
              Continue
            </button>
          )}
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
          {kind}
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
          {o.id} · {o.status}
        </p>
        <p>{o.response}</p>
        {!!o.amount && <p>{money(o.amount)}</p>}
      </div>
    );
  const b = balance(o);
  return (
    <section className="stack">
      <div className="kicker">{o.id}</div>
      <h2>{o.status}</h2>
      <p>{msg}</p>
      <div className="two">
        <article className="panel stack">
          <h3>{o.title}</h3>
          <b>
            {o.plan} · {o.days} days
          </b>
          <p>{o.items.concat(o.additionalTitles).join(" · ")}</p>
          <p>
            Free doorstep delivery · {o.locality}
            <br />
            {stamp(o.start)} → {stamp(o.end)} IST
          </p>
          {!!o.expires && o.expires > now && !ended.includes(o.status) && (
            <p>Temporary hold until {stamp(o.expires)}. Approval required.</p>
          )}
          {stages.indexOf(o.status) >= 7 && stages.indexOf(o.status) <= 10 && (
            <strong>
              {now > o.end
                ? "Return overdue"
                : Math.ceil((o.end - now) / 60000) + " minutes remaining"}
            </strong>
          )}
          <Breakdown q={o} />
          <h3>{b.status}</h3>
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
        <article className="panel">
          <h3>Order timeline</h3>
          {o.history.map((h: any, i: number) => (
            <div key={i} className="event">
              <b>{h.event}</b>
              <small>{stamp(h.at)}</small>
            </div>
          ))}
          {!ended.includes(o.status) && (
            <p>Next • {stages[stages.indexOf(o.status) + 1]}</p>
          )}
        </article>
      </div>
      {o.requests.map((r: any) => (
        <div className="panel" key={r.id}>
          {r.topic} · {r.status} {r.amount ? money(r.amount) : ""}
          <p>{r.response}</p>
        </div>
      ))}
      <h3>Order support</h3>
      <Support access={a} />
    </section>
  );
}
