"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="shell stack">
      <p className="kicker">Escape Gaming Arena</p>
      <h1>We couldn’t load this page</h1>
      <p>
        If you just submitted a request, check your private tracking link before
        trying again.
      </p>
      <div className="row">
        <button className="btn" onClick={reset}>
          Retry
        </button>
        <a className="btn ghost" href="/contact">
          Contact support
        </a>
      </div>
    </main>
  );
}
