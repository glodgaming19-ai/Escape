"use client";
import { paymentStatus } from "../lib/payment-display";
import type { Offer, Slideshow } from "../lib/slideshow";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import dynamic from "next/dynamic";
import { AdminDrawer } from "./admin-drawer";
import { SystemHealth } from "./system-health";
import { FrontDeskPayment } from "./front-desk-payment";
import { AdminRental } from "./admin-rental";
import { rentalStatus } from "../lib/availability";
import { ManualBooking } from "./manual-booking";
import { DeliverySettings } from "./delivery-settings";
import { BookingRecord } from "./booking-record";
import { ArenaAudio } from "./arena-audio";
import { StatusPill } from "./status-pill";
import {
  Activity,
  ArrowRight,
  ScanLine,
  Bell,
  Calendar,
  ChartNoAxesCombined,
  ClipboardList,
  Gamepad2,
  Gift,
  Image,
  LayoutDashboard,
  LogOut,
  Menu,
  Pencil,
  Search,
  Settings,
  Users,
  Wallet,
} from "lucide-react";
import { Brand } from "./ui";
import {
  PaymentGatewayStatus,
  type PaymentGatewaySettings,
} from "./payment-gateway-settings";
import { BrowserAlerts } from "./browser-alerts";

import type { GatewayRow } from "./admin-payments";
import { CouponManager, type Coupon } from "./coupon-manager";

import { LiveSessions } from "./live-sessions";

import {
  money,
  ist,
  time,
  settings,
  offers,
  longOffer,
  events,
  faq,
  type Plan,
} from "../lib/content";
const AdminOverview = dynamic(() =>
  import("./admin-overview").then((m) => m.AdminOverview),
);
const AdminPayments = dynamic(() =>
  import("./admin-payments").then((m) => m.AdminPayments),
);
const BarcodeScanner = dynamic(() =>
  import("./barcode-scanner").then((m) => m.BarcodeScanner),
);
const OfferEditor = dynamic(() =>
  import("./offer-editor").then((m) => m.OfferEditor),
);
const closedStatuses = new Set([
  "expired",
  "cancelled",
  "rejected",
  "no-show",
  "completed",
]);
const archivableStatuses = new Set([
  "expired",
  "cancelled",
  "rejected",
  "no-show",
]);

type Booking = {
  id: string;
  reference: string;
  name: string;
  email: string | null;
  offline_method?: string | null;
  platform: string;
  booking_mode?: "session" | "rental";
  rental_collected_at?: string | null;
  rental_returned_at?: string | null;
  plan_name: string;
  minutes: number;
  total: number;
  discount: number;
  base_price: number;
  additional_charges: number;
  created_at: string;
  status: string;
  payment: string;
  archived_at?: string | null;
  delivery_preference?: string | null;
  phone?: string;
  payment_required: boolean;
  payment_provider?: string;
  upi_reference?: string;
  upi_state?: string;
  starts_at: string;
  ends_at: string;
  notes: string;
  internal_notes: string;
  session_end?: string;
  session_start?: string;
  session_paused_at?: string | null;
};
type Expense = {
  id: number;
  label: string;
  category: string;
  amount: number;
  date: string;
  actual: boolean;
};
type Row = {
  id: number;
  kind: string;
  name: string;
  email: string;
  message: string;
  status: string;
  quotation: number | null;
  response: string | null;
  booking_id?: string;
  phone?: string;
  custom_details?: {
    platform: string;
    game: string;
    minutes: number;
    addons: string[];
    preferred?: string;
  };
  created_at: string;
};
type Entry = {
  id: string;
  name: string;
  email: string;
  status: string;
  reason: string;
};
type Site = {
  settings?: typeof settings;
  offers?: Offer[];
  slideshow?: Slideshow;
  events?: typeof events;
  faq?: typeof faq;
  policies?: Record<string, string>;
  giveaway?: unknown;
};
type Data = {
  bookings: Booking[];
  tickets: {
    booking_id: string;
    expires_at: string;
    redeemed_at: string | null;
  }[];
  gateway: GatewayRow[];
  coupons: Coupon[];
  reservations: {
    id: string;
    period: string;
    resources?: string;
    kind: string;
    booking_id: string | null;
  }[];
  packages: Plan[];
  customers: { id: string; name: string; email: string; notes: string }[];
  expenses: Expense[];
  payments: { booking_id: string; amount: number; created_at: string }[];
  inbox: Row[];
  pushKey: string | null;
  paymentGateway: PaymentGatewaySettings;
  notifications: {
    id: number;
    message: string;
    read: boolean;
    event_key?: string | null;
    created_at: string;
  }[];
  audit: { id: number; action: string; target: string; created_at: string }[];
  entries: Entry[];
  draws: {
    id: string;
    entry_id: string;
    confirmed: boolean;
    announced?: boolean;
    booking_id?: string | null;
    created_at: string;
  }[];
  site: { value: Site };
};
const datasetLabels: Record<string, string> = {
  bookings: "Bookings",
  tickets: "Tickets",
  gateway: "Gateway orders",
  coupons: "Promo codes",
  reservations: "Arena calendar",
  packages: "Packages",
  customers: "Customers",
  expenses: "Expenses",
  payments: "Payment ledger",
  inbox: "Custom requests",
  notifications: "Notifications",
  audit: "Audit logs",
  entries: "Lucky draw entries",
  draws: "Draws",
  site: "Website settings",
};
const tabSources: Record<string, string[]> = {
  Bookings: ["bookings", "packages"],
  "Booking Calendar": ["reservations", "bookings", "packages"],
  "Live Sessions": ["bookings"],
  Customers: ["customers"],
  Payments: ["payments", "gateway", "bookings"],
  "Gaming Packages": ["packages"],
  Expenses: ["expenses"],
  Availability: ["site"],
  "Offers and Banners": ["site"],
  "Promo Codes": ["coupons", "packages"],
  Events: ["site"],
  Giveaway: ["site", "entries", "draws"],
  "Custom Requests": ["inbox"],
  Notifications: ["notifications"],
  "Website Management": ["site"],
  "Audit Logs": ["audit"],
};
type DashboardResponse = Partial<Data> & {
  unavailable: string[];
  compatibility: string[];
};

function dashboardData(
  previous: Data | undefined,
  incoming: DashboardResponse,
): Data {
  const lists = Object.fromEntries(
    Object.keys(datasetLabels)
      .filter((key) => key !== "site")
      .map((key) => [key, []]),
  );
  const {
    unavailable: _unavailable,
    compatibility: _compatibility,
    ...values
  } = incoming;
  return { ...lists, site: { value: {} }, ...previous, ...values } as Data;
}

const tabs = [
  ["Overview", LayoutDashboard],
  ["Bookings", ClipboardList],
  ["Booking Calendar", Calendar],
  ["Live Sessions", Activity],
  ["Barcode Scanner", ScanLine],
  ["Customers", Users],
  ["Gaming Packages", Gamepad2],
  ["Availability", Calendar],
  ["Offers and Banners", Image],
  ["Promo Codes", Gift],
  ["Events", Calendar],
  ["Giveaway", Gift],
  ["Custom Requests", ClipboardList],
  ["Payments", Wallet],
  ["Expenses", Wallet],
  ["Revenue and Analytics", ChartNoAxesCombined],
  ["Notifications", Bell],
  ["Website Management", Image],
  ["Settings", Settings],
  ["Audit Logs", ClipboardList],
  ["System Health", Activity],
] as const;
const navigationGroups = [
  ["Overview", ["Overview", "Revenue and Analytics"]],
  [
    "Arena management",
    [
      "Bookings",
      "Booking Calendar",
      "Live Sessions",
      "Barcode Scanner",
      "Availability",
    ],
  ],
  [
    "Business management",
    ["Customers", "Payments", "Expenses", "Gaming Packages"],
  ],
  [
    "Marketing",
    [
      "Offers and Banners",
      "Promo Codes",
      "Events",
      "Giveaway",
      "Website Management",
      "Custom Requests",
    ],
  ],
  ["System", ["Notifications", "Settings", "Audit Logs"]],
  ["System Monitoring", ["System Health"]],
] as const;
const tabIcons = new Map<string, (typeof tabs)[number][1]>(tabs);
const navName: Record<string, string> = {
  Overview: "Dashboard Overview",
  "Live Sessions": "Live Gaming Sessions",
  "Gaming Packages": "Packages",
  "Offers and Banners": "Offers & Promotions",
  Giveaway: "Lucky Draw",
  "Revenue and Analytics": "Analytics",
};
function csv(
  name: string,
  rows: (string | number | boolean | null | undefined)[][],
) {
  const contents = rows
    .map((row) =>
      row
        .map((cell) => {
          let v = String(cell ?? "");
          if (/^[\s]*[=+@-]|^[\r\n\t]/.test(v)) v = "'" + v;
          return '"' + v.replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n");
  const url = URL.createObjectURL(
    new Blob([contents], { type: "text/csv;charset=utf-8" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name + ".csv";
  a.click();
  URL.revokeObjectURL(url);
}
const local = (d: FormDataEntryValue | null) =>
  typeof d === "string" && d ? d + ":00+05:30" : "";
const dateIST = (d: string) =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(
    new Date(d),
  );
function validMoney(v: FormDataEntryValue | null) {
  return Math.round(Number(v) * 100);
}
const statusActions: Record<string, string[]> = {
  pending: [
    "under review",
    "confirmed",
    "rejected",
    "cancelled",
    "rescheduled",
    "expired",
  ],
  "under review": [
    "confirmed",
    "rejected",
    "cancelled",
    "rescheduled",
    "expired",
  ],
  confirmed: ["ready", "started", "cancelled", "rescheduled", "no-show"],
  ready: ["started", "cancelled", "rescheduled", "no-show"],
  rescheduled: ["confirmed", "started", "cancelled", "rescheduled", "no-show"],
  started: ["completed"],
};
const bookingActionLabels: Record<string, string> = {
  "under review": "Send to review",
  confirmed: "Confirm booking",
  rejected: "Reject booking",
  cancelled: "Cancel booking",
  expired: "Expire unpaid hold",
  ready: "Check in",
  started: "Start session",
  completed: "Complete session",
  "no-show": "Mark no-show",
  received: "Mark paid",
  refunded: "Record refund",
};
const expenseSeed = [
  ["PS5 rental", 2583],
  ["GTA VI rental", 1582],
  ["Electricity", 200],
  ["Cleaning and setup", 100],
  ["Emergency budget", 535],
];
function SessionTimer({ end }: { end: string }) {
  const [now, set] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => set(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const seconds = Math.max(0, Math.ceil((Date.parse(end) - now) / 1000));
  return (
    <strong className={seconds <= 600 ? "accent" : ""}>
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      {seconds === 0
        ? " · Session time completed"
        : seconds <= 300
          ? " · Under 5 minutes remaining"
          : seconds <= 600
            ? " · Under 10 minutes remaining"
            : ""}
    </strong>
  );
}
export function Dashboard({
  signedIn,
  localPreview,
  initial,
}: {
  signedIn: boolean;
  localPreview: boolean;
  initial: Site | null;
}) {
  const router = useRouter();
  const [shareLink, setShareLink] = useState("");
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const [compatible, setCompatible] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState("Overview"),
    [collapsed, collapse] = useState(false),
    [data, setData] = useState<Data>(),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [notice, setNotice] = useState(""),
    [query, setQuery] = useState(""),
    [filter, setFilter] = useState(""),
    [bookingScope, setBookingScope] = useState("open"),
    [bookingPage, setBookingPage] = useState(0),
    [selectedRows, setSelectedRows] = useState<string[]>([]),
    [platform, setPlatform] = useState(""),
    [payment, setPayment] = useState(""),
    [day, setDay] = useState(""),
    [view, setView] = useState("timeline"),
    [selected, setSelected] = useState<Booking>(),
    [editExpense, setExpense] = useState<Expense>(),
    [editPlan, setPlan] = useState<Plan>(),
    [upload, setUpload] = useState("");
  const [folded, setFolded] = useState<string[]>([]);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [mobileViewport, setMobileViewport] = useState(false);
  useEffect(() => {
    const media = matchMedia("(max-width: 760px)");
    const check = () => {
      setMobileViewport(media.matches);
      if (!media.matches) setMobileMenu(false);
    };
    check();
    media.addEventListener("change", check);
    return () => media.removeEventListener("change", check);
  }, []);
  useEffect(() => {
    try {
      collapse(localStorage.getItem("escape-admin-compact") === "true");
      const saved = JSON.parse(
        localStorage.getItem("escape-admin-groups") ?? "[]",
      );
      if (Array.isArray(saved))
        setFolded(saved.filter((x) => typeof x === "string"));
    } catch {}
  }, []);
  useEffect(() => {
    if (!mobileMenu) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenu(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [mobileMenu]);
  function toggleGroup(group: string) {
    const next = folded.includes(group)
      ? folded.filter((value) => value !== group)
      : [...folded, group];
    setFolded(next);
    try {
      localStorage.setItem("escape-admin-groups", JSON.stringify(next));
    } catch {}
  }
  function toggleNavigation() {
    if (matchMedia("(max-width: 760px)").matches) setMobileMenu(!mobileMenu);
    else {
      collapse(!collapsed);
      try {
        localStorage.setItem("escape-admin-compact", String(!collapsed));
      } catch {}
    }
  }
  useEffect(() => {
    setBookingPage(0);
    setSelectedRows([]);
  }, [query, filter, platform, payment, day, bookingScope, tab]);
  async function load() {
    const res = await fetch("/api/admin", { cache: "no-store" });
    const v = await res.json();
    if (!res.ok)
      throw Error(
        res.status === 401
          ? "Your admin session expired. Sign in again."
          : "Could not connect to the admin service. Try again.",
      );
    setData((previous) => dashboardData(previous, v));
    setUnavailable(v.unavailable ?? []);
    setCompatible(v.compatibility ?? []);
  }
  async function retry() {
    setRefreshing(true);
    setErr("");
    try {
      await load();
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setRefreshing(false);
    }
  }
  useEffect(() => {
    if (!signedIn) return;
    const refresh = () => {
      if (!document.hidden) void load().catch((e) => setErr(e.message));
    };
    refresh();
    const id = setInterval(refresh, 20000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [signedIn]);
  async function request(
    value: Record<string, unknown> | FormData,
    refresh = true,
  ) {
    setBusy(true);
    setErr("");
    setNotice("");
    try {
      const r = await fetch("/api/admin", {
        method: "POST",
        ...(value instanceof FormData
          ? { body: value }
          : {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(value),
            }),
      });
      const v = await r.json();
      if (!r.ok) throw Error(v.error);
      if (refresh) await load();
      setNotice("Saved.");
      return v;
    } catch (e) {
      setErr((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  function form(handler: (f: FormData) => void | Promise<void>) {
    return (e: React.FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      void handler(new FormData(e.currentTarget));
    };
  }
  const WorkspaceIcon = tabIcons.get(tab) ?? Menu;
  const workspaceDescription: Record<string, string> = {
    Overview: "Review today’s reservations, sessions and revenue.",
    Bookings: "Find reservations and manage their booking and payment records.",
    "Offers and Banners": "Manage the offers customers see across the website.",
    Settings: "Manage arena settings and customer delivery.",
    "System Health": "Inspect the services that keep bookings and payments running.",
  };
  if (!signedIn)
    return (
      <main className="admin-login">
        <Brand />
        <form
          className="panel"
          onSubmit={form(async (f) => {
            if (
              await request(
                {
                  action: "login",
                  email: f.get("email"),
                  password: f.get("password"),
                },
                false,
              )
            )
              router.refresh();
          })}
        >
          <h1>Admin sign in</h1>
          {localPreview && (
            <p>
              Local preview email is <strong>admin@escape.test</strong>. Find
              your generated password in{" "}
              <code>.escape-local/admin-password.txt</code>.
            </p>
          )}
          <label>
            Email
            <input
              name="email"
              type="email"
              required
              autoComplete="username"
              defaultValue={localPreview ? "admin@escape.test" : ""}
            />
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              autoComplete="current-password"
            />
          </label>
          <button className="button" disabled={busy}>
            {busy ? "Signing in…" : "Sign In"}
          </button>
          {err && (
            <p role="alert" className="error">
              {err}
            </p>
          )}
        </form>
      </main>
    );
  const bookings = data?.bookings ?? [];
  const byCustomerEmail = new Map<string, Booking[]>();
  if (tab === "Customers")
    for (const booking of bookings) {
      const records = byCustomerEmail.get(booking.email ?? "");
      if (records) records.push(booking);
      else byCustomerEmail.set(booking.email ?? "", [booking]);
    }
  const today = dateIST(new Date().toISOString());
  const visible = bookings.filter(
    (b) =>
      (tab !== "Bookings"
        ? !b.archived_at
        : bookingScope === "archived"
          ? Boolean(b.archived_at)
          : !b.archived_at &&
            (bookingScope === "all" ||
              (bookingScope === "closed") === closedStatuses.has(b.status))) &&
      (!query ||
        [b.name, b.reference, b.email, b.plan_name].some((v) =>
          v?.toLowerCase().includes(query.toLowerCase()),
        )) &&
      (!filter || b.status === filter) &&
      (!platform || b.platform === platform) &&
      (!payment || b.payment === payment) &&
      (!day || dateIST(b.starts_at) === day),
  );
  const pageSize = 40;
  const pages = Math.max(1, Math.ceil(visible.length / pageSize));
  const page = Math.min(bookingPage, pages - 1);
  const pageRows = visible.slice(page * pageSize, (page + 1) * pageSize);
  const paymentRestricted = new Set([
    ...(data?.gateway ?? [])
      .filter((order) =>
        ["pending", "review", "verified"].includes(order.state),
      )
      .map((order) => order.booking_id),
    ...(data?.payments ?? []).map((entry) => entry.booking_id),
  ]);
  const canArchive = (booking: Booking) =>
    !compatible.includes("bookingArchive") &&
    !unavailable.some((key) => key === "gateway" || key === "payments") &&
    !booking.archived_at &&
    booking.payment === "unpaid" &&
    archivableStatuses.has(booking.status) &&
    booking.upi_state !== "submitted" &&
    !paymentRestricted.has(booking.id);
  const canBulkCancel = (b: Booking) =>
    !compatible.includes("bookingArchive") &&
    !unavailable.includes("gateway") &&
    !unavailable.includes("payments") &&
    !b.archived_at &&
    b.payment === "unpaid" &&
    ["pending", "under review"].includes(b.status) &&
    b.upi_state !== "submitted" &&
    !(data?.gateway ?? []).some(
      (order) =>
        order.booking_id === b.id &&
        ["verified", "review"].includes(order.state),
    ) &&
    !(data?.payments ?? []).some((entry) => entry.booking_id === b.id);
  const selection = visible.filter((b) => selectedRows.includes(b.id));
  const canCancelSelection = selection.length > 0;
  const canArchiveSelection =
    selection.length > 0 &&
    selection.every((b) =>
      bookingScope === "archived" ? b.archived_at : canArchive(b),
    );
  async function cancelSelection() {
    if (
      !window.confirm(
        "Cancel " +
          selection.length +
          " selected unpaid bookings and release their slots?",
      )
    )
      return;
    const result = await request({
      action: "cancel unpaid bookings",
      ids: selection.map((b) => b.id),
      confirmed: true,
    });
    if (result) {
      setSelectedRows([]);
      setNotice("Selected bookings cancelled.");
    }
  }
  async function archive(ids: string[], shouldArchive: boolean) {
    if (
      !window.confirm(
        (shouldArchive ? "Archive " : "Restore ") +
          ids.length +
          (ids.length === 1 ? " booking?" : " bookings?"),
      )
    )
      return;
    const updated = await request({
      action: "archive bookings",
      ids,
      archive: shouldArchive,
      confirmed: true,
    });
    if (updated) {
      setSelected(undefined);
      setSelectedRows([]);
      setNotice(shouldArchive ? "Bookings archived." : "Bookings restored.");
    }
  }
  const site = { ...initial, ...data?.site.value };
  const active = bookings.filter(
    (b) => !["rejected", "cancelled", "expired", "no-show"].includes(b.status),
  );
  const confirmed = active.filter((b) =>
    ["confirmed", "rescheduled", "ready", "started", "completed"].includes(
      b.status,
    ),
  );
  const gross = (data?.payments ?? [])
    .filter((p) => p.amount > 0)
    .reduce((a, b) => a + b.amount, 0);
  const refunds = -(data?.payments ?? [])
    .filter((p) => p.amount < 0)
    .reduce((a, b) => a + b.amount, 0);
  const expenses = (data?.expenses ?? [])
    .filter((e) => e.actual)
    .reduce((a, b) => a + b.amount, 0);
  const expected = confirmed.reduce((a, b) => a + b.total, 0);
  const pendingPayments = confirmed
    .filter((b) => b.payment === "unpaid")
    .reduce((a, b) => a + b.total, 0);
  const calendarStart = new Date((day || today) + "T00:00:00Z");
  if (view === "monthly") calendarStart.setUTCDate(1);
  const calendarLength =
    view === "weekly"
      ? 7
      : view === "monthly"
        ? new Date(
            Date.UTC(
              calendarStart.getUTCFullYear(),
              calendarStart.getUTCMonth() + 1,
              0,
            ),
          ).getUTCDate()
        : 1;
  const calendarDates = Array.from({ length: calendarLength }, (_, i) =>
    view === "timeline"
      ? ""
      : new Date(calendarStart.getTime() + i * 86400000)
          .toISOString()
          .slice(0, 10),
  );
  const reservations = (data?.reservations ?? []).map((r) => {
    const [start, end] = r.period.slice(1, -1).replaceAll('"', "").split(",");
    return {
      ...r,
      start,
      end,
      usesDisplay: r.resources ? r.resources.endsWith(",4)}") : true,
    };
  });
  const config = { ...settings, ...site.settings };
  const overrides = (
    config as typeof settings & {
      overrides?: Record<string, { open: number; close: number }>;
    }
  ).overrides;
  let available = 0;
  let reserved = 0;
  let remainingSlots = 0;
  for (
    let d = new Date(config.start + "T00:00Z");
    d.toISOString().slice(0, 10) <= config.end;
    d.setUTCDate(d.getUTCDate() + 1)
  ) {
    const key = d.toISOString().slice(0, 10);
    if (config.closed.includes(key)) continue;
    const opening = overrides?.[key] ?? config;
    const midnight = Date.parse(key + "T00:00:00+05:30");
    const start = midnight + opening.open * 60000;
    const end = midnight + opening.close * 60000;
    if (
      !config.paused &&
      !config.maintenance &&
      (config.pc || config.ps5) &&
      end > Date.now()
    ) {
      const first =
        start + Math.max(0, Math.ceil((Date.now() - start) / 900000)) * 900000;
      for (let stamp = first; stamp + 900000 <= end; stamp += 900000)
        if (
          !reservations.some(
            (r) =>
              r.usesDisplay &&
              Date.parse(r.start) < stamp + 900000 &&
              Date.parse(r.end) > stamp,
          )
        )
          remainingSlots++;
    }
    available += (end - start) / 60000;
    reserved += reservations
      .filter((r) => r.usesDisplay)
      .reduce(
        (minutes, r) =>
          minutes +
          Math.max(
            0,
            Math.min(end, Date.parse(r.end)) -
              Math.max(start, Date.parse(r.start)),
          ) /
            60000,
        0,
      );
  }
  const availabilityConflicts = active.filter((b) => {
    if (Date.parse(b.ends_at) < Date.now()) return false;
    const date = dateIST(b.starts_at);
    const opening = overrides?.[date] ?? config;
    if (b.booking_mode === "rental") {
      const rental = config.rental;
      return (
        date < (rental?.start ?? config.start) ||
        date > (rental?.end ?? config.end) ||
        !config.ps5
      );
    }
    const ending = dateIST(b.ends_at);
    const crossed = ending !== date;
    const closes = overrides?.[ending]?.close ?? config.close;
    const minute = (d: string) =>
      new Date(Date.parse(d) + 19800000).getUTCHours() * 60 +
      new Date(Date.parse(d) + 19800000).getUTCMinutes();
    const end = minute(b.ends_at) || 1440;
    return (
      date < config.start ||
      date > config.end ||
      config.closed.includes(date) ||
      !config[b.platform as "ps5" | "pc"] ||
      minute(b.starts_at) < opening.open ||
      (crossed
        ? !config.overnight ||
          ending > config.end ||
          config.closed.includes(ending) ||
          (end !== 1440 && end > closes)
        : end > opening.close)
    );
  });
  const booked = active.reduce((a, b) => a + b.minutes, 0);
  const completedMinutes = bookings
    .filter((b) => b.status === "completed")
    .reduce((sum, b) => sum + b.minutes, 0);
  const metrics = [
    ["Booking requests", bookings.length],
    ["Confirmed", confirmed.length],
    [
      "Pending",
      bookings.filter(
        (b) => b.status === "pending" || b.status === "under review",
      ).length,
    ],
    ["Today", active.filter((b) => dateIST(b.starts_at) === today).length],
    [
      "Upcoming",
      active.filter((b) => Date.parse(b.starts_at) > Date.now()).length,
    ],
    ["Completed", bookings.filter((b) => b.status === "completed").length],
    ["Cancelled", bookings.filter((b) => b.status === "cancelled").length],
    ["Customers", data?.customers.length ?? 0],
    ["Booked hours", (booked / 60).toFixed(1)],
    ["Operating hours", (available / 60).toFixed(1)],
    ["Unreserved operating hours", ((available - reserved) / 60).toFixed(1)],
    [
      "Reserved occupancy",
      available ? ((reserved / available) * 100).toFixed(1) + "%" : "—",
    ],
    ["Collected revenue", money(gross - refunds)],
    ["Expected revenue", money(expected)],
    [
      "Discounts on confirmed bookings",
      money(confirmed.reduce((sum, b) => sum + b.discount, 0)),
    ],
    [
      "Revenue per completed hour",
      completedMinutes
        ? money(Math.round(((gross - refunds) * 60) / completedMinutes))
        : "—",
    ],
    ["Outstanding", money(pendingPayments)],
    ["Actual expenses", money(expenses)],
    ["Net profit / loss", money(gross - refunds - expenses)],
  ];
  const clockField = (value: number) =>
    String(Math.floor(value / 60)).padStart(2, "0") +
    ":" +
    String(value % 60).padStart(2, "0");
  const minuteField = (value: FormDataEntryValue | null) =>
    String(value)
      .split(":")
      .reduce((a, b) => a * 60 + Number(b), 0);
  const current = bookings.find((b) => b.id === selected?.id);
  function go(s: string) {
    setTab(s);
    setMobileMenu(false);
    setSelected(undefined);
    setErr("");
    setNotice("");
  }
  const exportBookings = () =>
    csv("escape-bookings", [
      [
        "Reference",
        "Name",
        "Email",
        "Platform",
        "Plan",
        "Start",
        "End",
        "Amount (paise)",
        "Status",
        "Payment",
      ],
      ...visible.map((b) => [
        b.reference,
        b.name,
        b.email,
        b.platform,
        b.plan_name,
        b.starts_at,
        b.ends_at,
        b.total,
        b.status,
        b.payment,
      ]),
    ]);
  const sectionKey: Record<string, keyof Site> = {
    Availability: "settings",
    "Offers and Banners": "offers",
    Events: "events",
    "Website Management": "faq",
    Settings: "policies",
    Giveaway: "giveaway",
  };
  const key = sectionKey[tab];
  const defaultGiveaway = {
    enabled: false,
    permissions: false,
    opens: "2026-12-21T00:00:00+05:30",
    closes: "2026-12-27T23:59:00+05:30",
    rules: "Rules pending review",
    prize: "One day of PS5 gaming access",
    announcement: "",
  };
  const chart = (title: string, values: [string, number][]) => {
    const max = Math.max(1, ...values.map(([, v]) => Math.abs(v)));
    return (
      <article className="panel chart">
        <h3>{title}</h3>
        {values.length ? (
          values.map(([name, v]) => (
            <div key={name}>
              <span>{name}</span>
              <meter min={0} max={max} value={Math.abs(v)} />
              <b>{v.toLocaleString("en-IN")}</b>
            </div>
          ))
        ) : (
          <p>No records yet.</p>
        )}
      </article>
    );
  };
  const by = (rows: Booking[], field: (b: Booking) => string) =>
    Object.entries(
      rows.reduce<Record<string, number>>((acc, b) => {
        const k = field(b);
        acc[k] = (acc[k] || 0) + 1;
        return acc;
      }, {}),
    );
  const revenueByDay = Object.entries(
    (data?.payments ?? []).reduce<Record<string, number>>((acc, p) => {
      const d = dateIST(p.created_at);
      acc[d] = (acc[d] || 0) + p.amount / 100;
      return acc;
    }, {}),
  );
  const revenueByPackage = Object.entries(
    (data?.payments ?? []).reduce<Record<string, number>>((acc, p) => {
      const plan = bookings.find((b) => b.id === p.booking_id)?.plan_name;
      if (plan) acc[plan] = (acc[plan] || 0) + p.amount / 100;
      return acc;
    }, {}),
  );
  const missingHere = unavailable.filter((key) =>
    tabSources[tab]?.includes(key),
  );
  return (
    <main
      className={
        "admin-shell " +
        (collapsed ? "collapsed " : "") +
        (mobileMenu ? "nav-open" : "")
      }
    >
      {mobileMenu && (
        <button
          type="button"
          className="admin-nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileMenu(false)}
        />
      )}
      <aside id="admin-navigation">
        <div className="admin-brand">
          <Brand />
          <div>
            <strong>Escape</strong>
            <small>Arena operations</small>
          </div>
        </div>
        <nav aria-label="Arena workspaces">
          {navigationGroups.map(([group, names]) => {
            const isOpen =
              (collapsed && !mobileMenu) || !folded.includes(group);
            return (
              <div className="admin-nav-group" key={group}>
                <button
                  type="button"
                  className="admin-group-heading"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(group)}
                >
                  {group}
                  <span aria-hidden="true">{isOpen ? "−" : "+"}</span>
                </button>
                {isOpen &&
                  names.map((t) => {
                    const Icon = tabIcons.get(t)!;
                    const label = navName[t] || t;
                    const unread =
                      t === "Notifications"
                        ? data?.notifications.filter((n) => !n.read).length
                        : undefined;
                    return (
                      <button
                        key={t}
                        className="admin-nav-item"
                        aria-current={tab === t ? "page" : undefined}
                        onClick={() => go(t)}
                        aria-label={label}
                        title={label}
                      >
                        <Icon size={18} />
                        <span>{label}</span>
                        {Boolean(unread) && (
                          <small className="nav-counter">{unread}</small>
                        )}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </nav>
      </aside>
      <div className="admin-main">
        <div className="admin-top">
          <button
            className="icon"
            aria-label="Toggle navigation"
            aria-controls="admin-navigation"
            aria-expanded={mobileViewport ? mobileMenu : !collapsed}
            onClick={toggleNavigation}
          >
            <Menu />
          </button>
          <strong>Operations centre</strong>
          <ArenaAudio music={false} />
          <button
            className="icon"
            aria-label="Notifications"
            onClick={() => go("Notifications")}
          >
            <Bell size={18} />
            {data?.notifications.filter((n) => !n.read).length || ""}
          </button>
          <button
            className="icon"
            aria-label="Sign out"
            onClick={async () => {
              await request({ action: "logout" }, false);
              router.refresh();
            }}
          >
            <LogOut size={18} />
          </button>
        </div>
        <div className="admin-content">
          <div className="ops-workspace-title" data-motion="workspace" key={tab}>
            <div className="ops-title-icon" aria-hidden="true"><WorkspaceIcon size={23} /></div>
            <div className="ops-title-volume">
              <span>{navigationGroups.find(([, items]) => items.some((item) => item === tab))?.[0] ?? "Arena operations"}</span>
              <h1>{navName[tab] || tab}</h1>
              {workspaceDescription[tab] && <p>{workspaceDescription[tab]}</p>}
            </div>
          </div>
          {shareLink && (
            <div className="panel">
              <label>
                Private customer link
                <input
                  value={shareLink}
                  readOnly
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <button className="text-link" onClick={() => setShareLink("")}>
                Dismiss
              </button>
            </div>
          )}
          {err && (
            <p role="alert" className="admin-toast error">
              {err}
            </p>
          )}
          {notice && (
            <p role="status" className="admin-toast">
              {notice}
            </p>
          )}
          {data && Boolean(unavailable.length || compatible.length) && (
            <section className="panel admin-data-warning" role="status">
              <div>
                <strong>
                  {missingHere.length
                    ? "Some data for this page is unavailable"
                    : "Dashboard is running with limited data"}
                </strong>
                {unavailable.length > 0 && (
                  <p>
                    {unavailable
                      .map((key) => datasetLabels[key] ?? key)
                      .join(", ")}
                  </p>
                )}
                {compatible.includes("bookingArchive") && (
                  <p>
                    Apply the checkout experience migration to enable booking
                    archives and delivery preferences.
                  </p>
                )}
                {compatible.includes("gatewayAmounts") && (
                  <p>
                    Apply the FamGateway TTL and amounts migration to see
                    verified UPI amounts.
                  </p>
                )}
              </div>
              <button
                className="button secondary"
                disabled={refreshing}
                onClick={() => void retry()}
              >
                {refreshing ? "Retrying…" : "Retry unavailable data"}
              </button>
            </section>
          )}
          {!data ? (
            err ? (
              <button
                className="button secondary"
                onClick={() => {
                  setErr("");
                  void load().catch((e) => setErr(e.message));
                }}
              >
                Retry Dashboard
              </button>
            ) : (
              <div role="status" className="ops-skeleton">
                <span>Loading dashboard…</span>
                <i />
                <i />
                <i />
              </div>
            )
          ) : missingHere.length ? (
            <div className="panel admin-empty">
              <h2>This workspace needs a data refresh</h2>
              <p>
                Other workspaces are ready. Retry the unavailable data to
                continue here.
              </p>
            </div>
          ) : (
            <>
              {tab === "System Health" && <SystemHealth />}
              {tab === "Settings" && (
                <>
                  <PaymentGatewayStatus settings={data.paymentGateway} />
                  <DeliverySettings />
                </>
              )}
              <BrowserAlerts
                notices={data.notifications}
                pushKey={data.pushKey}
                controls={tab === "Notifications"}
              />
              {tab === "Barcode Scanner" && (
                <BarcodeScanner activate={() => void load()} />
              )}
              {tab === "Live Sessions" && (
                <LiveSessions
                  bookings={bookings}
                  busy={busy}
                  open={(id) => setSelected(bookings.find((b) => b.id === id))}
                  action={(id, change, detail) =>
                    void request({ action: "session", id, change, ...detail })
                  }
                  packages={data.packages}
                  offer={async (id, plan) => {
                    const value = await request({
                      action: "offer extension",
                      id,
                      plan,
                    });
                    if (value?.tracking)
                      setShareLink(window.location.origin + value.tracking);
                  }}
                />
              )}
              {["Overview", "Revenue and Analytics"].includes(tab) && (
                <AdminOverview
                  bookings={bookings}
                  payments={data.payments}
                  expenses={expenses}
                  capacity={available}
                  reserved={reserved}
                  unavailable={unavailable}
                  gatewayConfigured={data.paymentGateway.configured}
                  audit={data.audit}
                  freeMinutes={available - reserved}
                  slots={remainingSlots}
                  expiredTickets={
                    data.tickets.filter(
                      (t) =>
                        !t.redeemed_at &&
                        Date.parse(t.expires_at) <= Date.now(),
                    ).length
                  }
                  navigate={go}
                  exportRows={csv}
                  analytics={tab === "Revenue and Analytics"}
                />
              )}
              {tab === "Promo Codes" && (
                <CouponManager
                  coupons={data.coupons}
                  plans={data.packages}
                  busy={busy}
                  save={(value) => request({ action: "coupon", value })}
                  manage={(id, transition) =>
                    request({
                      action: "manage coupon",
                      id,
                      transition,
                      confirmed: true,
                    })
                  }
                />
              )}
              {tab === "Payments" && (
                <AdminPayments
                  rows={data.gateway}
                  bookings={bookings}
                  busy={busy}
                  refresh={() => void load()}
                  resolve={(order, note) =>
                    void request({
                      action: "resolve reconciliation",
                      order,
                      note,
                    })
                  }
                  reconcile={(order) =>
                    void request({ action: "reconcile", order })
                  }
                  open={(id) => setSelected(bookings.find((b) => b.id === id))}
                  exportRows={csv}
                />
              )}
              {tab === "Revenue and Analytics" && (
                <>
                  <div className="metrics">
                    {metrics.map(([k, v]) => (
                      <div className="panel" key={k}>
                        <span>{k}</span>
                        <strong>{v}</strong>
                      </div>
                    ))}
                  </div>
                  <div className="actions">
                    {[
                      ["Create Booking", "Bookings"],
                      ["Block Time Slot", "Booking Calendar"],
                      ["Add Offer", "Offers and Banners"],
                      ["Start Session", "Live Sessions"],
                      ["Add Expense", "Expenses"],
                      ["Edit Availability", "Availability"],
                    ].map(([label, dest]) => (
                      <button
                        key={label}
                        className="button secondary"
                        onClick={() => go(dest)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="event-grid">
                    {chart("Daily revenue (₹)", revenueByDay)}
                    {chart("Revenue by package (₹)", revenueByPackage)}
                    {chart(
                      "Daily bookings",
                      by(bookings, (b) => dateIST(b.starts_at)),
                    )}
                    {chart(
                      "Most popular packages",
                      by(bookings, (b) => b.plan_name),
                    )}
                    {chart(
                      "Platform mix",
                      by(bookings, (b) => b.platform.toUpperCase()),
                    )}
                    {chart(
                      "Peak booking hours (IST)",
                      by(bookings, (b) =>
                        new Intl.DateTimeFormat("en-IN", {
                          hour: "numeric",
                          timeZone: "Asia/Kolkata",
                          hour12: false,
                        }).format(new Date(b.starts_at)),
                      ),
                    )}
                    {chart("Revenue and expenses (₹)", [
                      ["Receipts", gross / 100],
                      ["Refunds", refunds / 100],
                      ["Expenses", expenses / 100],
                    ])}
                  </div>
                  <div className="panel">
                    <h3>Investment recovery</h3>
                    <progress
                      max={500000}
                      value={Math.max(0, Math.min(500000, gross - refunds))}
                    />
                    <p>
                      {money(gross - refunds)} collected · ₹5,000 recovery
                      target · ₹8,500 weekly PS5 revenue target · ₹3,500 target
                      surplus
                    </p>
                    <p>
                      Confirmation rate{" "}
                      {bookings.length
                        ? Math.round((confirmed.length / bookings.length) * 100)
                        : 0}
                      %
                    </p>
                  </div>
                </>
              )}
              {["Bookings", "Booking Calendar", "Live Sessions"].includes(
                tab,
              ) && (
                <>
                  {["Bookings", "Booking Calendar"].includes(tab) && (
                    <>
                      {bookings
                        .filter(
                          (b) =>
                            b.booking_mode === "rental" &&
                            b.rental_collected_at &&
                            !b.rental_returned_at &&
                            Date.parse(b.ends_at) <= Date.now(),
                        )
                        .map((b) => (
                          <div className="panel error" role="alert" key={b.id}>
                            PS5 rental {b.reference} is overdue. New PS5
                            reservations are blocked until the console returns.
                            Review upcoming PS5 bookings.
                            <ul>
                              {active
                                .filter(
                                  (item) =>
                                    item.id !== b.id &&
                                    item.platform === "ps5" &&
                                    item.status !== "completed" &&
                                    Date.parse(item.ends_at) > Date.now(),
                                )
                                .slice()
                                .sort(
                                  (a, c) =>
                                    Date.parse(a.starts_at) -
                                    Date.parse(c.starts_at),
                                )
                                .slice(0, 3)
                                .map((item) => (
                                  <li key={item.id}>
                                    <button
                                      className="text-link"
                                      onClick={() => setSelected(item)}
                                    >
                                      {item.reference} · {ist(item.starts_at)}{" "}
                                      IST
                                    </button>
                                  </li>
                                ))}
                            </ul>
                            <button
                              className="text-link"
                              onClick={() => setSelected(b)}
                            >
                              Manage overdue rental
                            </button>
                          </div>
                        ))}
                      <ManualBooking
                        packages={data.packages}
                        config={config}
                        refresh={() => void load().catch(() => {})}
                      />
                    </>
                  )}
                  {tab === "Booking Calendar" && (
                    <>
                      <form
                        className="panel actions"
                        onSubmit={form(async (f) => {
                          await request({
                            action: "block",
                            start: local(f.get("start")),
                            end: local(f.get("end")),
                            kind: f.get("kind"),
                          });
                        })}
                      >
                        <label>
                          From (IST)
                          <input name="start" required type="datetime-local" />
                        </label>
                        <label>
                          Until (IST)
                          <input name="end" required type="datetime-local" />
                        </label>
                        <label>
                          Reason
                          <select name="kind">
                            <option>blocked</option>
                            <option>maintenance</option>
                            <option>giveaway</option>
                          </select>
                        </label>
                        <button className="button" disabled={busy}>
                          Block Time
                        </button>
                      </form>
                      <div className="actions">
                        {["daily", "weekly", "monthly", "timeline"].map((v) => (
                          <button
                            key={v}
                            className={
                              "button " + (view === v ? "" : "secondary")
                            }
                            onClick={() => setView(v)}
                          >
                            {v}
                          </button>
                        ))}
                      </div>
                      <label className="calendar-date">
                        Calendar date
                        <input
                          type="date"
                          value={day || today}
                          onChange={(e) => setDay(e.target.value)}
                        />
                      </label>
                      <div className={"calendar-admin " + view}>
                        {calendarDates.map((date) => {
                          const periods = reservations.filter(
                            (r) =>
                              !date ||
                              (dateIST(r.start) <= date &&
                                dateIST(
                                  new Date(Date.parse(r.end) - 1).toISOString(),
                                ) >= date),
                          );
                          const open =
                            date &&
                            date >= config.start &&
                            date <= config.end &&
                            !config.closed.includes(date) &&
                            !config.paused &&
                            !config.maintenance &&
                            (config.ps5 || config.pc);
                          const gaps: [number, number][] = [];
                          if (open && ["daily", "weekly"].includes(view)) {
                            const hours = overrides?.[date] ?? config;
                            const midnight = Date.parse(
                              date + "T00:00:00+05:30",
                            );
                            const end = midnight + hours.close * 60000;
                            let cursor = Math.max(
                              Date.now(),
                              midnight + hours.open * 60000,
                            );
                            for (const period of periods.filter(
                              (r) => r.usesDisplay,
                            )) {
                              const from = Date.parse(period.start),
                                until = Date.parse(period.end);
                              if (from > cursor)
                                gaps.push([cursor, Math.min(end, from)]);
                              cursor = Math.max(cursor, until);
                            }
                            if (cursor < end) gaps.push([cursor, end]);
                          }
                          return (
                            <section
                              className="panel calendar-day"
                              key={date || "timeline"}
                            >
                              <h3>
                                {date
                                  ? new Intl.DateTimeFormat("en-IN", {
                                      weekday: "short",
                                      day: "numeric",
                                      month: "short",
                                      timeZone: "UTC",
                                    }).format(new Date(date))
                                  : "All reservations"}
                              </h3>
                              {date && ["daily", "weekly"].includes(view) && (
                                <div className="calendar-free">
                                  <strong>Shared display open time</strong>
                                  {gaps
                                    .filter(([a, b]) => b - a >= 900000)
                                    .map(([a, b]) => (
                                      <span key={a}>
                                        {time(new Date(a).toISOString())}–
                                        {time(new Date(b).toISOString())} IST
                                      </span>
                                    ))}
                                  {!gaps.some(([a, b]) => b - a >= 900000) && (
                                    <small>No free 15-minute blocks.</small>
                                  )}
                                </div>
                              )}
                              {periods.length ? (
                                periods.map((r) => {
                                  const b = bookings.find(
                                    (i) => i.id === r.booking_id,
                                  );
                                  return (
                                    <article
                                      key={r.id}
                                      className={
                                        "panel calendar-entry " +
                                        (b?.platform || r.kind) +
                                        (b
                                          ? " calendar-" +
                                            b.status.split(" ")[0]
                                          : "")
                                      }
                                    >
                                      <strong>{b?.reference || r.kind}</strong>
                                      <p>
                                        {ist(r.start)} – {ist(r.end)}
                                      </p>
                                      {b ? (
                                        <button
                                          className="text-link"
                                          onClick={() => setSelected(b)}
                                        >
                                          {b.plan_name}{" "}
                                          <StatusPill
                                            value={
                                              b.booking_mode === "rental"
                                                ? rentalStatus(b)
                                                : b.status
                                            }
                                          />{" "}
                                          {b.booking_mode === "rental"
                                            ? " · Take-home rental"
                                            : dateIST(b.starts_at) !==
                                                dateIST(b.ends_at) &&
                                              " · Overnight"}
                                        </button>
                                      ) : (
                                        <button
                                          className="button secondary"
                                          disabled={busy}
                                          onClick={() => {
                                            if (
                                              confirm(
                                                "Release this blocked time?",
                                              )
                                            )
                                              void request({
                                                action: "unblock",
                                                id: r.id,
                                              });
                                          }}
                                        >
                                          Release
                                        </button>
                                      )}
                                    </article>
                                  );
                                })
                              ) : (
                                <p>No reservations.</p>
                              )}
                            </section>
                          );
                        })}
                      </div>
                    </>
                  )}
                  {tab === "Bookings" && (
                    <div className="booking-scope" aria-label="Booking views">
                      {[
                        ["open", "Open"],
                        ["closed", "Closed"],
                        ["archived", "Archived"],
                        ["all", "All unarchived"],
                      ].map(([value, name]) => (
                        <button
                          type="button"
                          key={value}
                          aria-pressed={bookingScope === value}
                          onClick={() => {
                            setBookingScope(value);
                            setFilter("");
                          }}
                        >
                          {name}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="filters">
                    <div className="admin-search"><Search size={17} aria-hidden="true" />
                    <input
                      placeholder="Search bookings"
                      aria-label="Search bookings"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    </div>
                    <input
                      aria-label="Filter by date"
                      type="date"
                      value={day}
                      onChange={(e) => setDay(e.target.value)}
                    />
                    <select
                      aria-label="Filter by status"
                      value={filter}
                      onChange={(e) => {
                        const status = e.target.value;
                        setFilter(status);
                        if (
                          tab === "Bookings" &&
                          status &&
                          ["open", "closed"].includes(bookingScope)
                        )
                          setBookingScope(
                            closedStatuses.has(status) ? "closed" : "open",
                          );
                      }}
                    >
                      <option value="">All statuses</option>
                      {[
                        ...Object.keys(statusActions),
                        "completed",
                        "cancelled",
                        "rejected",
                        "expired",
                        "no-show",
                      ].map((s) => (
                        <option key={s} value={s}>
                          {s[0].toUpperCase() + s.slice(1)}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Filter by platform"
                      value={platform}
                      onChange={(e) => setPlatform(e.target.value)}
                    >
                      <option value="">All platforms</option>
                      <option>ps5</option>
                      <option>pc</option>
                    </select>
                    <select
                      aria-label="Filter by payment status"
                      value={payment}
                      onChange={(e) => setPayment(e.target.value)}
                    >
                      <option value="">All payment states</option>
                      <option value="unpaid">Unpaid</option>
                      <option value="received">Paid</option>
                      <option value="refunded">Refunded</option>
                    </select>
                    <button
                      className="button secondary"
                      onClick={exportBookings}
                    >
                      Export CSV
                    </button>
                  </div>
                  {tab === "Payments" && (
                    <div className="panel">
                      <h3>Manual payment ledger</h3>
                      <p>{money(gross - refunds)} net receipts</p>
                      {data.payments.map((p) => (
                        <p key={p.created_at + p.booking_id}>
                          {
                            bookings.find((b) => b.id === p.booking_id)
                              ?.reference
                          }{" "}
                          · {money(p.amount)} · {ist(p.created_at)}
                        </p>
                      ))}
                    </div>
                  )}
                  {selectedRows.length > 0 && (
                    <div className="booking-bulk">
                      <span>{selectedRows.length} selected</span>
                      <button
                        className="button secondary"
                        disabled={busy || !canArchiveSelection}
                        onClick={() =>
                          void archive(
                            selectedRows,
                            bookingScope !== "archived",
                          )
                        }
                      >
                        {bookingScope === "archived"
                          ? "Restore selected"
                          : "Archive selected"}
                      </button>
                      {canCancelSelection && (
                        <button
                          className="button secondary"
                          disabled={busy}
                          onClick={() => void cancelSelection()}
                        >
                          Cancel selected
                        </button>
                      )}
                      <button
                        className="text-link"
                        onClick={() => setSelectedRows([])}
                      >
                        Clear selection
                      </button>
                    </div>
                  )}
                  <div className="table">
                    <table>
                      <thead>
                        <tr>
                          {tab === "Bookings" && (
                            <th scope="col">
                              <button
                                type="button"
                                className="text-link"
                                onClick={() => {
                                  const ids = pageRows
                                    .filter(
                                      (b) =>
                                        canBulkCancel(b) ||
                                        canArchive(b) ||
                                        b.archived_at,
                                    )
                                    .map((b) => b.id);
                                  setSelectedRows(
                                    ids.every((id) => selectedRows.includes(id))
                                      ? selectedRows.filter(
                                          (id) => !ids.includes(id),
                                        )
                                      : [
                                          ...new Set([...selectedRows, ...ids]),
                                        ].slice(0, 50),
                                  );
                                }}
                              >
                                Select page
                              </button>
                            </th>
                          )}
                          {[
                            "Reference",
                            "Customer",
                            "Session",
                            "Session time (IST)",
                            "Created (IST)",
                            "Amount",
                            "Status",
                            "Payment",
                            "Actions",
                          ].map((h) => (
                            <th key={h}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {pageRows
                          .filter(
                            (b) =>
                              tab !== "Live Sessions" ||
                              [
                                "confirmed",
                                "ready",
                                "rescheduled",
                                "started",
                              ].includes(b.status),
                          )
                          .map((b) => (
                            <tr key={b.id}>
                              {tab === "Bookings" && (
                                <td>
                                  {(canArchive(b) ||
                                    canBulkCancel(b) ||
                                    Boolean(b.archived_at)) && (
                                    <input
                                      type="checkbox"
                                      aria-label={"Select " + b.reference}
                                      checked={selectedRows.includes(b.id)}
                                      onChange={(e) =>
                                        setSelectedRows((ids) =>
                                          e.target.checked
                                            ? [...ids, b.id]
                                            : ids.filter((id) => id !== b.id),
                                        )
                                      }
                                      disabled={
                                        selectedRows.length >= 50 &&
                                        !selectedRows.includes(b.id)
                                      }
                                    />
                                  )}
                                </td>
                              )}
                              <td>{b.reference}</td>
                              <td>
                                {b.name}
                                <br />
                                <small>{b.email}</small>
                              </td>
                              <td>
                                {b.platform.toUpperCase()} · {b.plan_name} ·{" "}
                                {b.minutes} min
                              </td>
                              <td>
                                {ist(b.starts_at)}
                                <br />
                                {ist(b.ends_at)}
                                <br />
                                {b.status === "started" && b.session_end && (
                                  <SessionTimer end={b.session_end} />
                                )}
                              </td>
                              <td>{ist(b.created_at)}</td>
                              <td>{money(b.total)}</td>
                              <td>
                                <StatusPill
                                  value={b.archived_at ? "archived" : b.status}
                                />
                              </td>
                              <td>
                                <StatusPill value={paymentStatus(b)} />
                              </td>
                              <td>
                                <button
                                  className="text-link"
                                  onClick={() => setSelected(b)}
                                >
                                  Manage <ArrowRight size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    {!visible.length && (
                      <div className="admin-empty">
                        <strong>No bookings in this view</strong>
                        <p>Try a different status, date, or booking view.</p>
                        <button
                          className="text-link"
                          onClick={() => {
                            setQuery("");
                            setFilter("");
                            setPayment("");
                            setDay("");
                            setPlatform("");
                          }}
                        >
                          Clear filters
                        </button>
                      </div>
                    )}
                  </div>
                  {visible.length > pageSize && (
                    <div className="table-pages">
                      <span>
                        {page * pageSize + 1}–
                        {Math.min(visible.length, (page + 1) * pageSize)} of{" "}
                        {visible.length} bookings
                      </span>
                      <button
                        className="button secondary"
                        disabled={page === 0}
                        onClick={() => setBookingPage(page - 1)}
                      >
                        Previous
                      </button>
                      <button
                        className="button secondary"
                        disabled={page === pages - 1}
                        onClick={() => setBookingPage(page + 1)}
                      >
                        Next
                      </button>
                    </div>
                  )}
                </>
              )}
              {current && (
                <AdminDrawer
                  heading={current.reference}
                  close={() => setSelected(undefined)}
                >
                  <div className="drawer-status">
                    <StatusPill
                      value={
                        current.archived_at
                          ? "archived"
                          : current.booking_mode === "rental"
                            ? rentalStatus(current)
                            : current.status
                      }
                    />
                    <StatusPill value={paymentStatus(current)} />
                    <strong>{money(current.total)}</strong>
                  </div>
                  {err && (
                    <p role="alert" className="error">
                      {err}
                    </p>
                  )}
                  {notice && (
                    <p role="status" className="accent">
                      {notice}
                    </p>
                  )}
                  <p>
                    {current.plan_name} · {current.platform.toUpperCase()} ·{" "}
                    {current.minutes} min
                  </p>
                  {current.booking_mode === "rental" && (
                    <AdminRental
                      booking={current}
                      busy={busy}
                      action={(transition) =>
                        void request({
                          action: "rental",
                          id: current.id,
                          transition,
                          confirmed: true,
                        })
                      }
                    />
                  )}
                  {current.delivery_preference && (
                    <p>
                      Ticket delivery via{" "}
                      {current.delivery_preference === "both"
                        ? "email and WhatsApp"
                        : current.delivery_preference === "whatsapp"
                          ? "WhatsApp"
                          : "email"}
                    </p>
                  )}
                  {(current.archived_at || canArchive(current)) && (
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        void archive([current.id], !current.archived_at)
                      }
                    >
                      {current.archived_at
                        ? "Restore booking"
                        : "Archive booking"}
                    </button>
                  )}
                  {current.notes && <p>Customer request: {current.notes}</p>}
                  <p>
                    {current.name} · {current.email}{" "}
                    {current.phone && (
                      <>
                        ·{" "}
                        <a className="text-link" href={"tel:" + current.phone}>
                          {current.phone}
                        </a>
                      </>
                    )}{" "}
                    · {ist(current.starts_at)} – {ist(current.ends_at)}
                  </p>
                  <div className="actions">
                    {[
                      ...(statusActions[current.status] ?? []),
                      ...(current.payment === "received" &&
                      !current.offline_method
                        ? ["refunded"]
                        : []),
                    ]
                      .filter(
                        (s) =>
                          s !== "rescheduled" &&
                          !(
                            current.booking_mode === "rental" &&
                            (["ready", "started", "completed"].includes(s) ||
                              (current.rental_collected_at &&
                                !current.rental_returned_at))
                          ) &&
                          !(
                            s === "started" && current.payment === "received"
                          ) &&
                          !(
                            s === "confirmed" &&
                            current.payment_required &&
                            current.payment !== "received"
                          ),
                      )
                      .map((status) => (
                        <button
                          className="button secondary"
                          disabled={busy}
                          key={status}
                          onClick={() => {
                            if (
                              confirm(
                                (bookingActionLabels[status] ?? status) + "?",
                              )
                            )
                              void request({
                                action: "booking",
                                id: current.id,
                                status,
                                expectedPayment: current.payment,
                              });
                          }}
                        >
                          {bookingActionLabels[status] ?? status}
                        </button>
                      ))}
                  </div>
                  {current.upi_state === "submitted" &&
                    current.status === "under review" && (
                      <section className="checkout-card" key={current.id}>
                        <h3>Review UPI transfer</h3>
                        <p>
                          Customer reference{" "}
                          <strong>{current.upi_reference}</strong> · Expected{" "}
                          <strong>{money(current.total)}</strong>
                        </p>
                        <p>
                          {localPreview
                            ? "Use the test amount and reference above."
                            : "Check the received payment in your bank or merchant UPI app. Enter the amount and reference from that record."}
                        </p>
                        <form
                          onSubmit={form(async (f) => {
                            if (
                              confirm(
                                localPreview
                                  ? "Approve this test payment?"
                                  : "Confirm the transfer was received?",
                              )
                            )
                              await request({
                                action: "review upi",
                                id: current.id,
                                approved: true,
                                received: validMoney(f.get("received")),
                                reference: f.get("reference"),
                              });
                          })}
                        >
                          <div className="custom-grid">
                            <label>
                              Received amount (₹)
                              <input
                                name="received"
                                type="number"
                                min=".01"
                                step=".01"
                                required
                              />
                            </label>
                            <label>
                              Received UTR
                              <input
                                name="reference"
                                inputMode="numeric"
                                pattern="[0-9]{12}"
                                maxLength={12}
                                required
                              />
                            </label>
                          </div>
                          <div className="actions">
                            <button className="button" disabled={busy}>
                              Verify and Confirm Booking
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={busy}
                              onClick={() => {
                                if (
                                  confirm(
                                    "Reject this reference and let the customer try again?",
                                  )
                                )
                                  void request({
                                    action: "review upi",
                                    id: current.id,
                                    approved: false,
                                  });
                              }}
                            >
                              Reject Reference
                            </button>
                          </div>
                        </form>
                      </section>
                    )}
                  {data.tickets.some(
                    (t) =>
                      t.booking_id === current.id &&
                      !t.redeemed_at &&
                      Date.parse(t.expires_at) <= Date.now(),
                  ) && (
                    <button
                      className="button secondary"
                      disabled={busy}
                      onClick={() =>
                        void request({
                          action: "reissue ticket",
                          id: current.id,
                        })
                      }
                    >
                      Reissue Expired Ticket
                    </button>
                  )}
                  {current.status === "started" && current.session_end && (
                    <>
                      <SessionTimer end={current.session_end} />
                      <form
                        onSubmit={form(async (f) => {
                          await request({
                            action: "extend",
                            id: current.id,
                            minutes: Number(f.get("minutes")),
                            charge: validMoney(f.get("charge")),
                          });
                        })}
                      >
                        <label>
                          Extra minutes
                          <input
                            name="minutes"
                            type="number"
                            min="15"
                            max="720"
                            step="15"
                            required
                          />
                        </label>
                        <label>
                          Approved charge (₹)
                          <input
                            name="charge"
                            type="number"
                            min="0"
                            step=".01"
                            defaultValue="0"
                            required
                          />
                        </label>
                        <button className="button" disabled={busy}>
                          Extend Session
                        </button>
                      </form>
                    </>
                  )}
                  {statusActions[current.status]?.includes("rescheduled") &&
                    !current.rental_collected_at && (
                      <form
                        onSubmit={form(async (f) => {
                          await request({
                            action: "booking",
                            id: current.id,
                            status: "rescheduled",
                            start: local(f.get("start")),
                          });
                        })}
                      >
                        <label>
                          {current.booking_mode === "rental"
                            ? "Reschedule pickup to (IST)"
                            : "Reschedule to (IST)"}
                          <input name="start" type="datetime-local" required />
                        </label>
                        <button className="button" disabled={busy}>
                          Reschedule
                        </button>
                      </form>
                    )}
                  <form
                    key={current.id}
                    onSubmit={form(async (f) => {
                      await request({
                        action: "notes",
                        id: current.id,
                        note: f.get("note"),
                      });
                    })}
                  >
                    <label>
                      Internal notes
                      <textarea
                        name="note"
                        defaultValue={current.internal_notes || ""}
                      />
                    </label>
                    <button className="button secondary" disabled={busy}>
                      Save Notes
                    </button>
                  </form>
                  {((current.payment === "unpaid" &&
                    ["pending", "under review"].includes(current.status)) ||
                    (current.payment === "received" &&
                      current.offline_method)) && (
                    <FrontDeskPayment
                      total={current.total}
                      paid={current.payment === "received"}
                      canReverse={
                        Boolean(current.offline_method) &&
                        !["started", "completed"].includes(current.status)
                      }
                      save={(value) => request({ ...value, id: current.id })}
                    />
                  )}
                  <BookingRecord
                    key={current.id}
                    id={current.id}
                    revision={current.status + current.payment + notice}
                    transaction={current.upi_reference}
                  />
                </AdminDrawer>
              )}
              {tab === "Customers" && (
                <>
                  <button
                    className="button secondary"
                    onClick={() =>
                      csv("escape-customers", [
                        ["Name", "Email"],
                        ...data.customers.map((c) => [c.name, c.email]),
                      ])
                    }
                  >
                    Export CSV
                  </button>
                  <div className="event-grid">
                    {data.customers.map((c) => {
                      const records = byCustomerEmail.get(c.email) ?? [];
                      const completed = records.filter(
                        (b) => b.status === "completed",
                      );
                      return (
                        <article className="panel" key={c.id}>
                          <h3>{c.name}</h3>
                          <p>{c.email}</p>
                          <p>
                            {completed.length} visits ·{" "}
                            {completed.reduce((a, b) => a + b.minutes, 0) / 60}{" "}
                            hours ·{" "}
                            {money(
                              completed
                                .filter((b) => b.payment === "received")
                                .reduce((a, b) => a + b.total, 0),
                            )}{" "}
                            paid
                          </p>
                          {records.map((b) => (
                            <button
                              className="text-link"
                              key={b.id}
                              onClick={() => setSelected(b)}
                            >
                              {b.reference}{" "}
                              <StatusPill
                                value={b.archived_at ? "archived" : b.status}
                              />
                            </button>
                          ))}
                          <form
                            onSubmit={form(async (f) => {
                              await request({
                                action: "customer note",
                                id: c.id,
                                note: f.get("note"),
                              });
                            })}
                          >
                            <label>
                              Internal notes
                              <textarea
                                name="note"
                                maxLength={2000}
                                defaultValue={c.notes || ""}
                              />
                            </label>
                            <button
                              className="button secondary"
                              disabled={busy}
                            >
                              Save Notes
                            </button>
                          </form>
                          <button
                            className="text-link"
                            disabled={busy}
                            onClick={() => {
                              if (
                                confirm(
                                  "Anonymize this customer and revoke their tracking links?",
                                )
                              )
                                void request({
                                  action: "customer delete",
                                  id: c.id,
                                });
                            }}
                          >
                            Anonymize Customer
                          </button>
                        </article>
                      );
                    })}
                  </div>
                  {!data.customers.length && <p>No customers yet.</p>}
                </>
              )}
              {tab === "Gaming Packages" && (
                <>
                  <div className="event-grid">
                    {data.packages.map((p) => (
                      <article className="panel" key={p.id}>
                        <h3>{p.name}</h3>
                        <p>
                          {p.platform.toUpperCase()} · {p.minutes} min ·{" "}
                          {money(p.price)}
                        </p>
                        <p>
                          {p.booking_mode === "rental"
                            ? "Take-home rental"
                            : "In-arena session"}{" "}
                          · {p.active ? "Active" : "Inactive"}
                        </p>
                        <button
                          className="text-link"
                          onClick={() => setPlan(p)}
                        >
                          <Pencil size={15} /> Edit
                        </button>
                      </article>
                    ))}
                  </div>
                  <form
                    className="panel"
                    key={editPlan?.id || "new"}
                    onSubmit={form(async (f) => {
                      if (
                        await request({
                          action: "package",
                          value: {
                            id: f.get("id"),
                            name: f.get("name"),
                            platform: f.get("platform"),
                            booking_mode: f.get("booking_mode"),
                            minutes: Number(f.get("minutes")),
                            price: validMoney(f.get("price")),
                            discount: validMoney(f.get("discount")),
                            promo_price: f.get("promo_price")
                              ? validMoney(f.get("promo_price"))
                              : null,
                            promo_until: f.get("promo_until")
                              ? local(f.get("promo_until"))
                              : null,
                            available_from: f.get("available_from") || null,
                            available_until: f.get("available_until") || null,
                            description: f.get("description") || null,
                            image: f.get("image") || null,
                            featured: f.get("featured") || null,
                            active: f.get("active") === "on",
                          },
                        })
                      )
                        setPlan(undefined);
                    })}
                  >
                    <h3>{editPlan ? "Edit package" : "Add package"}</h3>
                    <label>
                      ID
                      <input
                        name="id"
                        required
                        pattern="[a-z0-9-]+"
                        defaultValue={editPlan?.id}
                        readOnly={!!editPlan}
                      />
                    </label>
                    <label>
                      Name
                      <input
                        name="name"
                        required
                        defaultValue={editPlan?.name}
                      />
                    </label>
                    <label>
                      Platform
                      <select name="platform" defaultValue={editPlan?.platform}>
                        <option value="ps5">PS5</option>
                        <option value="pc">PC</option>
                      </select>
                    </label>
                    <label>
                      Booking mode
                      <select
                        name="booking_mode"
                        defaultValue={editPlan?.booking_mode ?? "session"}
                      >
                        <option value="session">In-arena gaming session</option>
                        <option value="rental">Take-home PS5 rental</option>
                      </select>
                    </label>
                    <label>
                      Minutes
                      <input
                        name="minutes"
                        required
                        type="number"
                        min="15"
                        max="1440"
                        step="15"
                        defaultValue={editPlan?.minutes}
                      />
                    </label>
                    <label>
                      Price (₹)
                      <input
                        name="price"
                        type="number"
                        required
                        min="0"
                        step=".01"
                        defaultValue={
                          editPlan ? editPlan.price / 100 : undefined
                        }
                      />
                    </label>
                    <label>
                      Discount (₹)
                      <input
                        name="discount"
                        type="number"
                        min="0"
                        step=".01"
                        defaultValue={(editPlan?.discount ?? 0) / 100}
                      />
                    </label>
                    <label>
                      Description and restrictions
                      <textarea
                        name="description"
                        maxLength={500}
                        defaultValue={editPlan?.description ?? ""}
                      />
                    </label>
                    <label>
                      Package image URL
                      <input
                        name="image"
                        defaultValue={editPlan?.image ?? ""}
                      />
                    </label>
                    <label>
                      Highlight
                      <select
                        name="featured"
                        defaultValue={editPlan?.featured ?? ""}
                      >
                        <option value="">None</option>
                        <option>recommended</option>
                        <option>best value</option>
                      </select>
                    </label>
                    <label className="check">
                      <input
                        name="active"
                        type="checkbox"
                        defaultChecked={editPlan?.active ?? true}
                      />{" "}
                      Active
                    </label>
                    <div className="custom-grid">
                      <label>
                        Promotional price (₹)
                        <input
                          type="number"
                          min="0"
                          step=".01"
                          name="promo_price"
                          defaultValue={
                            editPlan?.promo_price != null
                              ? editPlan.promo_price / 100
                              : undefined
                          }
                        />
                      </label>
                      <label>
                        Promotion ends (IST)
                        <input
                          type="datetime-local"
                          name="promo_until"
                          defaultValue={
                            editPlan?.promo_until
                              ? new Date(
                                  Date.parse(editPlan.promo_until) + 19800000,
                                )
                                  .toISOString()
                                  .slice(0, 16)
                              : undefined
                          }
                        />
                      </label>
                      <label>
                        Available from
                        <input
                          type="date"
                          name="available_from"
                          defaultValue={editPlan?.available_from || undefined}
                        />
                      </label>
                      <label>
                        Available until
                        <input
                          type="date"
                          name="available_until"
                          defaultValue={editPlan?.available_until || undefined}
                        />
                      </label>
                    </div>
                    <button className="button" disabled={busy}>
                      Save Package
                    </button>
                    {editPlan && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setPlan(undefined)}
                      >
                        Add New
                      </button>
                    )}
                  </form>
                </>
              )}
              {tab === "Expenses" && (
                <>
                  <div className="actions">
                    <button
                      className="button secondary"
                      onClick={() =>
                        csv("escape-expenses", [
                          [
                            "Label",
                            "Category",
                            "Amount (paise)",
                            "Date",
                            "Actual",
                          ],
                          ...data.expenses.map((e) => [
                            e.label,
                            e.category,
                            e.amount,
                            e.date,
                            e.actual,
                          ]),
                        ])
                      }
                    >
                      Export CSV
                    </button>
                  </div>
                  <div className="event-grid">
                    {data.expenses.map((e) => (
                      <article className="panel" key={e.id}>
                        <h3>{e.label}</h3>
                        <p>
                          {money(e.amount)} · {e.date} ·{" "}
                          {e.actual ? "Actual" : "Estimate"}
                        </p>
                        <button
                          className="text-link"
                          onClick={() => setExpense(e)}
                        >
                          <Pencil size={15} /> Edit
                        </button>
                      </article>
                    ))}
                  </div>
                  <form
                    className="panel"
                    key={editExpense?.id || "new"}
                    onSubmit={form(async (f) => {
                      if (
                        await request({
                          action: "expense",
                          id: editExpense?.id,
                          value: {
                            label: f.get("label"),
                            category: f.get("category"),
                            amount: validMoney(f.get("amount")),
                            date: f.get("date"),
                            actual: f.get("actual") === "on",
                          },
                        })
                      )
                        setExpense(undefined);
                    })}
                  >
                    <h3>{editExpense ? "Edit expense" : "Add expense"}</h3>
                    <label>
                      Label
                      <input
                        name="label"
                        required
                        defaultValue={editExpense?.label}
                      />
                    </label>
                    <label>
                      Category
                      <input
                        name="category"
                        required
                        defaultValue={editExpense?.category}
                      />
                    </label>
                    <label>
                      Amount (₹)
                      <input
                        name="amount"
                        type="number"
                        min="0"
                        step=".01"
                        required
                        defaultValue={
                          editExpense ? editExpense.amount / 100 : undefined
                        }
                      />
                    </label>
                    <label>
                      Date
                      <input
                        name="date"
                        type="date"
                        required
                        defaultValue={editExpense?.date || today}
                      />
                    </label>
                    <label className="check">
                      <input
                        name="actual"
                        type="checkbox"
                        defaultChecked={editExpense?.actual ?? true}
                      />{" "}
                      Actual expense
                    </label>
                    <button className="button" disabled={busy}>
                      Save Expense
                    </button>
                    {editExpense && (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => setExpense(undefined)}
                      >
                        Add New
                      </button>
                    )}
                  </form>
                  <details className="panel">
                    <summary>Estimated starting budget · ₹5,000</summary>
                    {expenseSeed.map(([n, v]) => (
                      <p key={n}>
                        {n} · ₹{v}
                      </p>
                    ))}
                  </details>
                </>
              )}
              {tab === "Custom Requests" && (
                <>
                  {data.inbox.map((r) => (
                    <form
                      className="panel"
                      key={r.id}
                      onSubmit={form(async (f) => {
                        await request({
                          action: "inbox",
                          id: r.id,
                          status: f.get("status"),
                          quotation: f.get("quotation")
                            ? validMoney(f.get("quotation"))
                            : null,
                          response: f.get("response"),
                        });
                      })}
                    >
                      <h3>
                        {r.kind} ·{" "}
                        {r.name ||
                          bookings.find((b) => b.id === r.booking_id)
                            ?.reference}
                      </h3>
                      <p>
                        {r.email}
                        {r.phone && (
                          <>
                            {" "}
                            ·{" "}
                            <a className="text-link" href={"tel:" + r.phone}>
                              {r.phone}
                            </a>
                          </>
                        )}
                      </p>
                      {r.custom_details && (
                        <dl className="summary">
                          <dt>Platform</dt>
                          <dd>
                            {r.custom_details.platform === "ps5"
                              ? "PlayStation 5"
                              : "Gaming PC"}
                          </dd>
                          <dt>Game</dt>
                          <dd>{r.custom_details.game}</dd>
                          <dt>Duration</dt>
                          <dd>{r.custom_details.minutes} min</dd>
                          <dt>Add-ons</dt>
                          <dd>
                            {r.custom_details.addons.join(", ") || "None"}
                          </dd>
                          {r.custom_details.preferred && (
                            <>
                              <dt>Preferred date</dt>
                              <dd>{r.custom_details.preferred}</dd>
                            </>
                          )}
                        </dl>
                      )}
                      <p>{r.message}</p>
                      <label>
                        Status
                        <select name="status" defaultValue={r.status}>
                          {[
                            "new",
                            "reviewing",
                            "quoted",
                            "accepted",
                            "scheduled",
                            "completed",
                            "rejected",
                          ].map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Quotation (₹)
                        <input
                          name="quotation"
                          type="number"
                          min="0"
                          step=".01"
                          defaultValue={
                            r.quotation === null ? undefined : r.quotation / 100
                          }
                        />
                      </label>
                      <label>
                        Admin response
                        <textarea
                          name="response"
                          maxLength={2000}
                          defaultValue={r.response || ""}
                        />
                      </label>
                      <button className="button" disabled={busy}>
                        Save Response
                      </button>
                    </form>
                  ))}
                  {!data.inbox.length && <p>No messages yet.</p>}
                </>
              )}
              {tab === "Notifications" && (
                <>
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => request({ action: "read" })}
                  >
                    Mark all as read
                  </button>
                  {data.notifications.map((n) => (
                    <p key={n.id}>
                      <StatusPill value={n.read ? "read" : "unread"} />{" "}
                      {n.message} · {ist(n.created_at)}
                    </p>
                  ))}
                  {!data.notifications.length && <p>No notifications yet.</p>}
                </>
              )}
              {tab === "Audit Logs" && (
                <>
                  {data.audit.map((a) => (
                    <p key={a.id}>
                      {a.action} · {a.target} · {ist(a.created_at)}
                    </p>
                  ))}
                  {!data.audit.length && (
                    <p>No administrative changes recorded.</p>
                  )}
                </>
              )}
              {tab === "Availability" && (
                <form
                  className="panel"
                  onSubmit={form(async (f) => {
                    await request({
                      action: "site",
                      value: {
                        ...site,
                        settings: {
                          ...settings,
                          ...site.settings,
                          start: f.get("startDate"),
                          end: f.get("endDate"),
                          open: minuteField(f.get("openTime")),
                          close: minuteField(f.get("closeTime")) || 1440,
                          overnight: f.get("overnight") === "on",
                          rental:
                            f.get("rentalSchedule") === "on"
                              ? {
                                  start: f.get("rentalStart"),
                                  end: f.get("rentalEnd"),
                                  pickupOpen: minuteField(f.get("pickupOpen")),
                                  pickupClose:
                                    minuteField(f.get("pickupClose")) || 1440,
                                  returnOpen: minuteField(f.get("returnOpen")),
                                  returnClose:
                                    minuteField(f.get("returnClose")) || 1440,
                                }
                              : null,
                          ps5: f.get("ps5") === "on",
                          pc: f.get("pc") === "on",
                          buffer: Number(f.get("buffer")),
                          paymentHoldMinutes: Number(
                            f.get("paymentHoldMinutes"),
                          ),
                          ticketValidityDays: Number(
                            f.get("ticketValidityDays"),
                          ),
                        },
                      },
                    });
                  })}
                >
                  <h2>Operating schedule</h2>
                  <p>
                    Both devices use one shared display. Overnight approval
                    allows eligible bookings to carry into the next open day.
                  </p>
                  <fieldset className="panel stack">
                    <legend>Take-home rental schedule</legend>
                    <label className="check">
                      <input
                        name="rentalSchedule"
                        type="checkbox"
                        defaultChecked={Boolean(config.rental)}
                      />
                      Use separate rental dates and handover hours
                    </label>
                    <p>
                      Pickup dates set when rentals can begin. Returns can fall
                      on the next date, within their own hours.
                    </p>
                    <div className="custom-grid">
                      <label>
                        First pickup date
                        <input
                          name="rentalStart"
                          type="date"
                          defaultValue={config.rental?.start ?? config.start}
                        />
                      </label>
                      <label>
                        Last pickup date
                        <input
                          name="rentalEnd"
                          type="date"
                          defaultValue={config.rental?.end ?? config.end}
                        />
                      </label>
                      <label>
                        Pickup opens (IST)
                        <input
                          name="pickupOpen"
                          type="time"
                          defaultValue={clockField(
                            config.rental?.pickupOpen ?? config.open,
                          )}
                        />
                      </label>
                      <label>
                        Pickup closes (IST)
                        <input
                          name="pickupClose"
                          type="time"
                          defaultValue={clockField(
                            (config.rental?.pickupClose ?? config.close) % 1440,
                          )}
                        />
                      </label>
                      <label>
                        Returns open (IST)
                        <input
                          name="returnOpen"
                          type="time"
                          defaultValue={clockField(
                            config.rental?.returnOpen ?? config.open,
                          )}
                        />
                      </label>
                      <label>
                        Returns close (IST)
                        <input
                          name="returnClose"
                          type="time"
                          defaultValue={clockField(
                            (config.rental?.returnClose ?? config.close) % 1440,
                          )}
                        />
                      </label>
                    </div>
                  </fieldset>
                  <div className="custom-grid">
                    <label>
                      First operating date
                      <input
                        name="startDate"
                        type="date"
                        defaultValue={config.start}
                        required
                      />
                    </label>
                    <label>
                      Last operating date
                      <input
                        name="endDate"
                        type="date"
                        defaultValue={config.end}
                        required
                      />
                    </label>
                    <label>
                      Opens (IST)
                      <input
                        name="openTime"
                        type="time"
                        defaultValue={clockField(config.open)}
                        required
                      />
                    </label>
                    <label>
                      Closes (IST)
                      <input
                        name="closeTime"
                        type="time"
                        defaultValue={clockField(config.close % 1440)}
                        required
                      />
                    </label>
                    <label>
                      Booking buffer (minutes)
                      <input
                        name="buffer"
                        type="number"
                        min="0"
                        max="120"
                        defaultValue={config.buffer}
                        required
                      />
                    </label>
                    <label>
                      Manual / test payment hold (minutes)
                      <input
                        name="paymentHoldMinutes"
                        type="number"
                        min="1"
                        max="60"
                        defaultValue={config.paymentHoldMinutes ?? 15}
                        required
                      />
                    </label>
                    <label>
                      Ticket validity (days)
                      <input
                        name="ticketValidityDays"
                        type="number"
                        min="1"
                        max="10"
                        defaultValue={config.ticketValidityDays ?? 10}
                        required
                      />
                    </label>
                    <div>
                      <label className="check">
                        <input
                          name="overnight"
                          type="checkbox"
                          defaultChecked={config.overnight}
                        />{" "}
                        Enable overnight availability
                      </label>
                      <label className="check">
                        <input
                          name="ps5"
                          type="checkbox"
                          defaultChecked={config.ps5}
                        />{" "}
                        PS5 available
                      </label>
                      <label className="check">
                        <input
                          name="pc"
                          type="checkbox"
                          defaultChecked={config.pc}
                        />{" "}
                        PC available
                      </label>
                    </div>
                  </div>
                  <p>
                    FamGateway uses the five-minute expiry returned by each
                    order.
                  </p>
                  <button className="button" disabled={busy}>
                    Save Operating Schedule
                  </button>
                </form>
              )}
              {tab === "Availability" && availabilityConflicts.length > 0 && (
                <div className="panel">
                  <h3>Bookings outside current availability</h3>
                  {availabilityConflicts.map((b) => (
                    <p key={b.id}>
                      <button
                        className="text-link"
                        onClick={() => setSelected(b)}
                      >
                        {b.reference} · {ist(b.starts_at)}
                      </button>
                    </p>
                  ))}
                </div>
              )}
              {key && (
                <>
                  {tab === "Offers and Banners" && (
                    <form
                      className="panel"
                      onSubmit={form(async (f) => {
                        const v = await request(f, false);
                        if (v) setUpload(v.url);
                      })}
                    >
                      <label>
                        Upload a banner or poster
                        <input
                          name="image"
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/avif"
                          required
                        />
                      </label>
                      <button className="button" disabled={busy}>
                        Upload
                      </button>
                      {upload && (
                        <>
                          <label>
                            Image URL
                            <input readOnly value={upload} />
                          </label>
                          <img
                            className="upload-preview"
                            src={upload}
                            alt="Uploaded banner preview"
                          />
                        </>
                      )}
                    </form>
                  )}
                  {tab === "Offers and Banners" ? (
                    <OfferEditor
                      initial={site.offers && !site.slideshow && !site.offers.some((row) => row.href === longOffer.href)
                        ? [longOffer, ...site.offers]
                        : (site.offers ?? offers)}
                      initialSettings={site.slideshow}
                      upload={upload}
                      busy={busy}
                      save={async (rows, slideshow) =>
                        Boolean(await request({
                          action: "slideshow",
                          value: { offers: rows, slideshow },
                        }))
                      }
                    />
                  ) : (
                    <form
                      className="panel"
                      key={key}
                      onSubmit={form(async (f) => {
                        try {
                          const v = JSON.parse(String(f.get("json")));
                          await request({
                            action: "site",
                            value: { ...site, [key]: v },
                          });
                        } catch {
                          setErr("Enter valid JSON.");
                        }
                      })}
                    >
                      <h3>Edit {tab.toLowerCase()}</h3>
                      <label>
                        {key === "settings"
                          ? "Settings (opening and closing minutes from midnight IST)"
                          : "Content JSON"}
                        <textarea
                          className="json"
                          name="json"
                          required
                          defaultValue={JSON.stringify(
                            site[key] ??
                              (key === "giveaway" ? defaultGiveaway : {}),
                            null,
                            2,
                          )}
                        />
                      </label>
                      <button className="button" disabled={busy}>
                        Save Changes
                      </button>
                    </form>
                  )}
                </>
              )}
              {tab === "Website Management" && (
                <form
                  className="panel"
                  key={config.contactPhone}
                  onSubmit={form(async (fields) => {
                    await request({
                      action: "business contact",
                      phone: String(fields.get("contactPhone")).replace(
                        /[\s()-]/g,
                        "",
                      ),
                    });
                  })}
                >
                  <h3>Business contact</h3>
                  <label>
                    Public phone number
                    <input
                      name="contactPhone"
                      type="tel"
                      defaultValue={config.contactPhone}
                      required
                      pattern="\+91[6-9][0-9 ]{9,13}"
                    />
                  </label>
                  <button className="button" disabled={busy}>
                    Save phone number
                  </button>
                </form>
              )}
              {tab === "Giveaway" && (
                <>
                  <div className="actions">
                    <button
                      className="button secondary"
                      onClick={() =>
                        csv("escape-giveaway", [
                          ["Name", "Email", "Status"],
                          ...data.entries.map((e) => [
                            e.name,
                            e.email,
                            e.status,
                          ]),
                        ])
                      }
                    >
                      Export Entries
                    </button>
                    <button
                      className="button"
                      disabled={busy}
                      onClick={() => {
                        if (confirm("Draw a winner from verified entrants?"))
                          void request({ action: "draw" });
                      }}
                    >
                      Draw Winner
                    </button>
                  </div>
                  <p>
                    {data.entries.filter((e) => e.status === "verified").length}{" "}
                    verified entries
                  </p>
                  {data.entries.map((e) => (
                    <form
                      className="panel"
                      key={e.id}
                      onSubmit={form(async (f) => {
                        await request({
                          action: "entry",
                          id: e.id,
                          status: f.get("status"),
                          reason: f.get("reason"),
                        });
                      })}
                    >
                      <h3>
                        {e.name} <StatusPill value={e.status} />
                      </h3>
                      <p>{e.email}</p>
                      <label>
                        Review
                        <select name="status">
                          <option>verified</option>
                          <option>disqualified</option>
                        </select>
                      </label>
                      <label>
                        Reason
                        <textarea name="reason" defaultValue={e.reason || ""} />
                      </label>
                      <button className="button" disabled={busy}>
                        Save Review
                      </button>
                    </form>
                  ))}
                  {data.draws.map((d) => (
                    <article className="panel" key={d.id}>
                      <h3>
                        {data.entries.find((e) => e.id === d.entry_id)?.name}
                      </h3>
                      <p>
                        {ist(d.created_at)} ·{" "}
                        {d.confirmed ? "Confirmed" : "Pending confirmation"}
                      </p>
                      {d.booking_id && (
                        <p>
                          Prize ticket{" "}
                          {data.tickets.find(
                            (t) => t.booking_id === d.booking_id,
                          )?.redeemed_at
                            ? "redeemed"
                            : "unredeemed"}
                          {" · "}
                          <button
                            className="text-link"
                            onClick={() =>
                              setSelected(
                                bookings.find((b) => b.id === d.booking_id),
                              )
                            }
                          >
                            View Prize Booking
                          </button>
                        </p>
                      )}
                      {d.confirmed && !d.announced && (
                        <form
                          onSubmit={form(async (f) => {
                            if (
                              confirm(
                                "Publish this announcement to the public giveaway page?",
                              )
                            )
                              await request({
                                action: "publish winner",
                                id: d.id,
                                message: f.get("message"),
                              });
                          })}
                        >
                          <label>
                            Public winner announcement
                            <textarea
                              name="message"
                              required
                              maxLength={300}
                              placeholder="Use a display name the winner agreed to share."
                            />
                          </label>
                          <button className="button secondary" disabled={busy}>
                            Publish Winner
                          </button>
                        </form>
                      )}
                      {d.announced && <p>Winner announcement published.</p>}
                      {!d.confirmed && (
                        <form
                          onSubmit={form(async (f) => {
                            if (
                              confirm(
                                "Confirm the winner and reserve this time?",
                              )
                            ) {
                              const value = await request({
                                action: "confirm draw",
                                id: d.id,
                                start: local(f.get("start")),
                                end: local(f.get("end")),
                              });
                              if (value?.tracking)
                                setShareLink(
                                  window.location.origin + value.tracking,
                                );
                            }
                          })}
                        >
                          <label>
                            Prize access begins (IST)
                            <input
                              name="start"
                              type="datetime-local"
                              required
                            />
                          </label>
                          <label>
                            Prize access ends (IST)
                            <input name="end" type="datetime-local" required />
                          </label>
                          <button className="button" disabled={busy}>
                            Confirm Winner and Reserve Time
                          </button>
                        </form>
                      )}
                    </article>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
