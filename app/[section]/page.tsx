import { Phone } from "lucide-react";
import { contactPhoneLabel } from "../../lib/content";
import Link from "next/link";
import { PageBanner } from "../../components/page-banner";
import { CustomerPortal } from "../../components/customer-portal";
import { notFound } from "next/navigation";
import { CustomBooking } from "../../components/custom-booking";
import { checkoutMode } from "../../lib/checkout";
import { content } from "../../lib/db";
import {
  Shell,
  Heading,
  OfferSection,
  EventSection,
  PriceSection,
  Faq,
} from "../../components/public";
import { PlatformCards, GiveawayCountdown } from "../../components/ui";
import { Booking, Tracking, Enquiry } from "../../components/booking";
type Props = {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ plan?: string; date?: string; mode?: string }>;
};
const names: Record<string, string> = {
  gaming: "Gaming experiences",
  pricing: "Gaming plans & pricing",
  offers: "Festival offers",
  events: "Festival events",
  book: "Book your slot",
  track: "Track your booking",
  contact: "Contact Escape",
  policies: "Booking policies",
  giveaway: "Lucky winner giveaway",
};
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: Props) {
  const { section } = await params;
  return {
    title: names[section],
    robots: section === "track" ? { index: false, follow: false } : undefined,
  };
}
export default async function Section({ params, searchParams }: Props) {
  const { section } = await params;
  if (!Object.hasOwn(names, section)) notFound();
  const data = await content();
  const q = await searchParams;
  const extra = data as typeof data & {
    policies?: Record<string, string>;
    giveaway?: {
      enabled: boolean;
      permissions: boolean;
      opens: string;
      closes: string;
      rules: string;
      prize: string;
      announcement: string;
    };
  };
  return (
    <Shell data={data}>
      <PageBanner page={section} title={names[section]} />
      {section === "gaming" && (
        <section className="section wrap">
          <PlatformCards />
          <p>
            One shared display supports one solo session at a time. Special
            arrangements depend on availability.
          </p>
          <Link className="button" href="/pricing">
            Explore Gaming Plans
          </Link>
        </section>
      )}
      {section === "pricing" && <PriceSection data={data} />}
      {section === "offers" && <OfferSection data={data} all />}
      {section === "events" && <EventSection data={data} standalone />}
      {section === "book" && (
        <section className="section wrap">
          <nav className="booking-modes" aria-label="Booking type">
            <Link
              className={q.mode === "custom" ? "button secondary" : "button"}
              aria-current={q.mode === "custom" ? undefined : "page"}
              href="/book"
            >
              Standard Booking
            </Link>
            <Link
              className={q.mode === "custom" ? "button" : "button secondary"}
              aria-current={q.mode === "custom" ? "page" : undefined}
              href="/book?mode=custom"
            >
              Custom Session
            </Link>
          </nav>
          {q.mode === "custom" ? (
            <CustomBooking online={data.online} />
          ) : (
            <Booking
              plans={data.plans}
              config={data.settings}
              online={data.online}
              checkoutEnabled={checkoutMode() !== "none"}
              initialPlan={q.plan}
              initialDate={q.date}
            />
          )}
        </section>
      )}
      {section === "track" && (
        <section className="section wrap">
          <Tracking />
          <CustomerPortal />
        </section>
      )}
      {section === "contact" && (
        <>
          <section className="section wrap contact-grid">
            <div>
              <Heading
                label="PUNE"
                title="Get in touch"
                description={data.settings.location}
              />
              <p>
                Advance booking only. See the booking calendar for current
                opening hours and available dates. Detailed directions are
                shared privately with confirmed customers.
              </p>
              <a className="button" href={"tel:" + data.settings.contactPhone}>
                <Phone size={17} /> Call{" "}
                {contactPhoneLabel(data.settings.contactPhone)}
              </a>{" "}
              <a className="button secondary" href={data.settings.instagram}>
                Instagram · @itz._gg_
              </a>
            </div>
            <Enquiry />
            <div id="custom">
              <Heading
                label="SPECIAL ARRANGEMENTS"
                title="Request a custom package"
                description="Ask about extra gaming time, controllers, multiplayer or other games. Availability and quotes are confirmed individually."
              />
              <Link className="button" href="/book?mode=custom">
                Build a Custom Session
              </Link>
            </div>
          </section>
          <Faq data={data} />
        </>
      )}
      {section === "policies" && (
        <section className="section wrap policy">
          {Object.entries({
            booking:
              "Book in advance. A submitted request remains pending until the arena confirms it. Only one session can use the shared display at a time.",
            terms:
              "Observe applicable game age ratings. Younger customers need guardian involvement where appropriate. Arrive at the agreed time, treat equipment with care and ask the arena to approve extensions.",
            refund:
              "Contact Escape with your booking reference to ask about a refund. Staff reviews the transfer and reservation before recording any refund.",
            cancellation:
              "Use the tracking page to request cancellation or rescheduling. Approval depends on availability and the circumstances of the booking. Contact the arena about late arrivals, no-shows and refunds.",
            privacy:
              "We use your name, mobile number and email to manage your booking and contact you about it. Keep your tracking link private. Contact Escape to ask about access or deletion.",
            giveaway:
              "Complete at least 30 minutes of play, then open your private booking link to enter when registration is open. Eligibility, prize arrangements and draw rules will be published before entries open.",
            ...extra.policies,
          }).map(([key, body]) => (
            <article key={key} id={key}>
              <h2>
                {key === "cancellation"
                  ? "Cancellation and refunds"
                  : key.charAt(0).toUpperCase() + key.slice(1)}
              </h2>
              <p>{body}</p>
            </article>
          ))}
        </section>
      )}
      {section === "giveaway" && (
        <section className="section wrap">
          <article className="panel">
            <img className="giveaway-image" src="/prize.webp" alt="" />
            <h2>One full day of PS5 + GTA VI</h2>
            {extra.giveaway?.enabled && extra.giveaway.permissions && (
              <GiveawayCountdown
                opens={extra.giveaway.opens}
                closes={extra.giveaway.closes}
              />
            )}
            <p>
              Complete at least 30 minutes of play, then open your private
              booking link to enter when registration is open.{" "}
              <Link className="text-link" href="/policies#giveaway">
                Giveaway terms
              </Link>
            </p>
            <p>
              {extra.giveaway?.prize ||
                "The prize is temporary one-day gaming access."}
            </p>
            <p>
              {extra.giveaway?.rules ||
                "Registration is closed while prize arrangements, rules and eligibility are reviewed."}
            </p>
            {extra.giveaway?.announcement && (
              <p>{extra.giveaway.announcement}</p>
            )}
            {extra.giveaway?.enabled &&
              extra.giveaway.permissions &&
              extra.giveaway.rules &&
              Date.parse(extra.giveaway.opens) <= Date.now() &&
              Date.now() < Date.parse(extra.giveaway.closes) && (
                <Link className="button" href="/track">
                  Open Booking Tracker
                </Link>
              )}
          </article>
        </section>
      )}
    </Shell>
  );
}
