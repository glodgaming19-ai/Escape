export default function Loading() {
  return (
    <div className="route-loading" role="status" aria-live="polite" aria-atomic="true">
      <div className="route-loading-inner">
        <div className="route-loading-emblem" aria-hidden="true">
          <img src="/escape-icon.png" alt="" width={38} height={38} />
        </div>
        <div className="route-loading-copy">
          <strong>ESCAPE GAMING ARENA</strong>
          <span>Loading arena experience…</span>
        </div>
        <div className="route-loading-track" aria-hidden="true">
          <span />
        </div>
      </div>
    </div>
  );
}
