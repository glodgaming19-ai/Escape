export default function NotFound() {
  return (
    <main className="shell stack">
      <p className="kicker">Escape Gaming Arena / 404</p>
      <h1>Page not found</h1>
      <p>
        This link may have changed. You can check rental dates or follow an
        existing order.
      </p>
      <div className="row">
        <a className="btn" href="/">
          Home
        </a>
        <a className="btn ghost" href="/track">
          Track order
        </a>
      </div>
    </main>
  );
}
