import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { admin } from "../../../lib/admin";
import { productionSite } from "../../../lib/site";
import {
  armed,
  activationReport,
  diagnostic,
  startDiagnostic,
  confirmDiagnostic,
} from "../../../lib/owner-gateway-check";
import { hosted } from "../../../rental/gateway";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Owner payment check",
  robots: { index: false, follow: false },
};
const path = "/admin/gateway-check";

async function owner(post = false) {
  const h = await headers();
  if (
    process.env.VERCEL_ENV !== "production" ||
    !process.env.FAMGATEWAY_DIAGNOSTIC_UNTIL ||
    h.get("host") !== new URL(productionSite).host ||
    (post && h.get("origin") !== productionSite)
  )
    notFound();
  const user = await admin();
  if (user?.role !== "owner") notFound();
  return user;
}

async function create(form: FormData) {
  "use server";
  const user = await owner(true);
  if (form.get("approve") !== "one-rupee" || !armed(user.role)) notFound();
  try {
    await startDiagnostic(user);
  } catch {
    redirect(path + "?review=1");
  }
  redirect(path);
}

async function retry() {
  "use server";
  await owner(true);
  try {
    const row = await diagnostic();
    if (!row || !(await confirmDiagnostic(row))) throw Error();
  } catch {
    redirect(path + "?review=1");
  }
  redirect(path);
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ review?: string }>;
}) {
  const user = await owner();
  const row = await diagnostic().catch(() => undefined);
  const review = (await searchParams).review;
  const report = activationReport(user.role);
  const checks = {
    ...report.checks,
    "Single-use database check":
      row === undefined
        ? "Database read failed. Stop."
        : row
          ? "Already claimed. Never reset or pay twice."
          : null,
    "Review hold": review
      ? "Check existing activity in FamGateway before proceeding."
      : null,
  };
  const failures = Object.entries(checks).filter(
    ([, reason]) => reason !== null,
  );
  return (
    <main
      className="panel stack"
      style={{ maxWidth: 620, margin: "8vh auto", padding: "2rem" }}
    >
      <h1>Owner payment check · ₹1.00</h1>
      <p>One real UPI payment. No rental, reservation or rental receipt.</p>
      <section className="stack" style={{ overflowWrap: "anywhere" }}>
        <h2>Creation checks</h2>
        <p>
          Server UTC {report.serverUTC}
          <br />
          Deployment cutoff UTC {report.expiresUTC ?? "unavailable"}
        </p>
        {failures.length > 0 && (
          <ul role="alert">
            {failures.map(([key, reason]) => (
              <li key={key}>
                <strong>{key}</strong> — {reason}
              </li>
            ))}
          </ul>
        )}
        <details>
          <summary>Passed checks</summary>
          <ul>
            {Object.entries(checks)
              .filter(([, reason]) => reason === null)
              .map(([key]) => (
                <li key={key}>
                  {key}
                  {key === "Single-use database check"
                    ? " — no prior attempt"
                    : ""}
                </li>
              ))}
          </ul>
        </details>
        <small>
          Checks key presence and UPI format only. No payment request is sent by
          loading this page.
        </small>
      </section>
      {review && (
        <p role="alert">Check FamGateway before continuing. Never pay twice.</p>
      )}
      {row === undefined ? (
        <p>Diagnostic storage unavailable. Stop here.</p>
      ) : !row ? (
        report.allowed && !review ? (
          <form action={create} className="stack">
            <label>
              <input
                required
                type="checkbox"
                name="approve"
                value="one-rupee"
              />{" "}
              I have approval for one ₹1 payment from an authorised independent
              payer.
            </label>
            <button className="btn">Create one live ₹1 order</button>
          </form>
        ) : (
          <p>Creation locked.</p>
        )
      ) : (
        <>
          <p>Gateway order {row.provider_id || "unconfirmed"}</p>
          {!row.deadline ? (
            <p>
              Creation locked. Reconcile with FamGateway before any further
              payment.
            </p>
          ) : row.verified_at ? (
            <p>
              Signed webhook and server verification passed. Match ₹1 and UTR{" "}
              {row.utr} against the actual receiving account credit before
              declaring settlement.
            </p>
          ) : row.utr ? (
            <form action={retry}>
              <p>Signed webhook received. Verification pending.</p>
              <button className="btn">Recheck existing order</button>
            </form>
          ) : (
            <>
              <p>
                Awaiting signed payment. If already debited, do not pay again.
                Check the merchant ledger.
              </p>
              {armed(user.role) &&
              !review &&
              row.provider_id &&
              row.deadline > Date.now() ? (
                <a
                  className="btn"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={hosted(row.provider_id)}
                >
                  Open FamGateway · pay ₹1 once
                </a>
              ) : (
                <p>Checkout closed.</p>
              )}
            </>
          )}
          <a href={path}>Refresh status</a>
        </>
      )}
    </main>
  );
}
