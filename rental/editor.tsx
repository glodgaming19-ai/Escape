"use client";
import { useState } from "react";
import { Config } from "./config";
import { ps5, launchSlides, money, ist, stamp, day } from "./catalog";
import { State } from "./engine";
export type Change = (
  op: string,
  value?: unknown,
  id?: string,
) => Promise<boolean>;
export const sections: Record<string, keyof Config> = {
  Products: "products",
  Inventory: "inventory",
  "Rental Plans": "products",
  "Add-ons": "addons",
  Suppliers: "suppliers",
  "Offers & Coupons": "coupons",
  "Promotional Banners": "slides",
  "Website Management": "website",
  Settings: "settings",
  "Service Areas": "areas",
  "Rental Policies": "policies",
};
const templates: Record<string, any> = {
  products: { ...ps5, id: "", name: "", approved: false },
  inventory: {
    id: "",
    kind: "PS5",
    supplier: "",
    authorised: false,
    condition: "",
    state: "Ready",
    blockStart: "",
    blockEnd: "",
  },
  suppliers: {
    id: "",
    name: "",
    contact: "",
    agreement: "",
    liability: "",
    from: "",
    until: "",
    deadline: "",
    cost: 0,
    permission: false,
    paid: false,
    notes: "",
  },
  coupons: {
    code: "",
    product: "",
    from: "",
    until: "",
    minimum: 1,
    limit: 1,
    percent: 0,
    amount: 0,
    cap: 0,
    enabled: false,
  },
  slides: { ...launchSlides[0], id: "", enabled: false },
  areas: { pin: "", locality: "", distanceKm: 0, enabled: false },
  addons: {
    id: "",
    name: "",
    kind: "",
    price: 0,
    cost: 0,
    approved: false,
    enabled: false,
  },
  faq: { question: "", answer: "" },
};
const hints: Record<string, string> = {
  Settings:
    "Times use IST. Enter comma-separated HH:MM times. A handover time must also be a collection time. A zero radius uses only the PIN and locality list. Review the legal terms before enabling requests.",
  Products:
    "Use comma-separated inventory kinds for each complete kit, including all required controllers and games. Only publish authorised products.",
  Inventory:
    "One row per physical unit. Match the kind to the product kit. Leave supplier blank only for owned stock. Confirm rental permission for each item. Use the same stable ID throughout its lifetime.",
  Suppliers:
    "The ₹4,200 weekly estimate is for planning only. Record actual agreement cost here and mark it paid once. Do not duplicate it under expenses.",
  "Rental Plans":
    "The seven plans correspond to one through seven days. Enter amounts in rupees.",
  "Offers & Coupons":
    "One coupon per order. Set either a percentage or a fixed amount. A zero cap means no extra limit. Blank product applies to all.",
  "Promotional Banners":
    "Position controls order. Use local links. Slide 4 requires game and rental rights verification. Keep game promotions unpublished until verified.",
  "Rental Policies":
    "Changes create a new policy version. Review terms with the adult owner, then confirm approval in Settings.",
  "Add-ons":
    "Profit Guard blocks any enabled add-on priced below its approved daily supplier cost.",
  "Service Areas":
    "Add each supported PIN and locality pair with its actual distance. Enable delivery separately in Settings.",
};
const labels: Record<string, string> = {
  kit: "Required inventory kinds",
  supplier: "Supplier ID",
  kind: "Inventory kind",
  permission: "Onward rental permission confirmed",
  authorised: "Authorised for rental",
  rightsVerified: "Game availability & rental rights confirmed",
  approved: "Approved",
  opens: "Order acceptance starts",
  closes: "Last order date",
  earliest: "Earliest handover",
  latestReturn: "Latest return",
  deadline: "Supplier return deadline (IST)",
  paused: "Stop new orders",
  manualFallback:
    "Emergency manual checkout (owner only) • online gateway unavailable",
  gtaVerified:
    "Commercial GTA VI access confirmed (owner only) • PS5 kit must include PS5,CONTROLLER,GTA6",
  bufferMinutes: "Turnaround buffer in minutes",
  holdMinutes: "Request hold in minutes",
  policiesApproved: "Adult owner has approved the terms",
  cost: "Supplier cost",
  url: "Destination",
  from: "Start date",
  until: "End date",
  cap: "Maximum discount",
  limit: "Total uses",
  minimum: "Minimum days",
};
export const label = (v: string) =>
  labels[v] ||
  v.replace(/[A-Z]/g, (x) => " " + x).replace(/^./, (c) => c.toUpperCase());
export async function upload(file: File, hidden: boolean) {
  const body = new FormData();
  body.set("file", file);
  body.set("private", String(hidden));
  const res = await fetch("/api/media", { method: "POST", body });
  if (!res.ok)
    throw Error("Upload failed. Choose a JPEG, PNG or WebP under 4 MB.");
  return res.json();
}
export function Editor({
  page,
  s,
  change,
}: {
  page: string;
  s: State;
  change: Change;
}) {
  const [c, update] = useState(() => structuredClone(s.config)),
    [msg, set] = useState(""),
    [saving, wait] = useState(false);
  const section = sections[page];
  function field(
    k: string,
    v: any,
    write: (v: any) => void,
    title = label(k),
  ): React.ReactNode {
    if (Array.isArray(v))
      return (
        <div className="stack wide">
          {v.map((x, i) => (
            <details key={i}>
              <summary>
                {k === "plans"
                  ? i + 1 + " day · " + x.name + " · " + money(x.price)
                  : k === "policies"
                    ? [
                        "Rental terms",
                        "Cancellation",
                        "Privacy",
                        "Deposit",
                        "Delivery",
                        "Damage",
                      ][i]
                    : [
                        x.id,
                        x.name ||
                          x.title ||
                          x.kind ||
                          x.question ||
                          x.locality ||
                          x.code,
                        x.pin,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "New entry"}
              </summary>
              {field(
                k === "policies" ? "policy" : "item",
                x,
                (y) => {
                  v[i] = y;
                  update({ ...c });
                },
                title,
              )}
              {["areas", "faq", "coupons", "slides"].includes(k) && (
                <button
                  type="button"
                  className="icon"
                  onClick={() => write(v.filter((_, j) => j !== i))}
                >
                  Remove from draft
                </button>
              )}
              {k === "inventory" && (
                <p>
                  Order history ·{" "}
                  {s.orders
                    .filter((o) => o.units.includes(x.id))
                    .map((o) => o.id + " / " + o.status)
                    .join(", ") || "No rentals"}
                </p>
              )}
            </details>
          ))}
          {templates[k] && page !== "Rental Plans" && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => write([...v, structuredClone(templates[k])])}
            >
              + Add {k === "faq" ? "question" : page.replace(/s$/, "")}
            </button>
          )}
        </div>
      );
    if (typeof v === "object")
      return (
        <div className="two wide">
          {Object.keys(v)
            .filter((n) =>
              page === "Rental Plans" && k === "item" && v.plans
                ? n === "plans"
                : page === "Products"
                  ? n !== "plans"
                  : true,
            )
            .map((n) => (
              <div key={n} className={Array.isArray(v[n]) ? "wide" : ""}>
                {field(n, v[n], (y) => {
                  v[n] = y;
                  update({ ...c });
                })}
              </div>
            ))}
        </div>
      );
    if (typeof v === "boolean")
      return (
        <label className="check">
          <input
            type="checkbox"
            checked={v}
            onChange={(e) => write(e.target.checked)}
          />
          {title}
        </label>
      );
    if (k === "state")
      return (
        <label>
          State
          <select value={v} onChange={(e) => write(e.target.value)}>
            {[
              "Ready",
              "Inspection",
              "Maintenance",
              "Emergency block",
              "Retired",
            ].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
      );
    const cash = ["price", "amount", "cost", "deposit", "cap"].includes(k),
      date = [
        "opens",
        "closes",
        "earliest",
        "latestReturn",
        "from",
        "until",
        "blockStart",
        "blockEnd",
      ].includes(k);
    const image = ["image", "mobile", "hero", "mobileHero", "images"].includes(
      k,
    );
    return (
      <label>
        {title}
        {cash ? " (₹)" : ""}
        {[
          "policy",
          "answer",
          "description",
          "restrictions",
          "notes",
          "conditions",
          "paymentInstructions",
          "agreement",
          "intro",
        ].includes(k) ? (
          <textarea
            rows={k === "policy" ? 7 : 3}
            value={v}
            onChange={(e) => write(e.target.value)}
          />
        ) : (
          <input
            type={
              date
                ? "date"
                : k === "deadline"
                  ? "datetime-local"
                  : typeof v === "number"
                    ? "number"
                    : "text"
            }
            step={cash || k === "distanceKm" ? "0.01" : undefined}
            value={
              cash
                ? v / 100
                : k === "deadline" && v
                  ? new Date(Date.parse(v) + 19800000)
                      .toISOString()
                      .slice(0, 16)
                  : v
            }
            onChange={(e) =>
              write(
                cash
                  ? Math.round(+e.target.value * 100)
                  : typeof v === "number"
                    ? +e.target.value
                    : k === "deadline" && e.target.value
                      ? e.target.value + ":00+05:30"
                      : e.target.value,
              )
            }
          />
        )}
        {image && (
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f)
                try {
                  wait(true);
                  const data = await upload(f, false);
                  write(k === "images" && v ? v + "," + data.url : data.url);
                  set("Uploaded. Save changes to publish.");
                } catch (e) {
                  set((e as Error).message);
                } finally {
                  wait(false);
                }
            }}
          />
        )}
      </label>
    );
  }
  return (
    <div className="panel stack">
      <p>{hints[page]}</p>
      {field(section, c[section], (v) => update({ ...c, [section]: v }))}
      <div className="row">
        <button
          disabled={saving}
          className="btn"
          onClick={async () => {
            wait(true);
            if (await change("configure", c)) set("Changes saved.");
            wait(false);
          }}
        >
          Save changes
        </button>
        {msg}
      </div>
    </div>
  );
}
