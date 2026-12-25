export default function Loading() {
  return (
    <div className="loading" role="status">
      <img
        src="/escape-logo.webp"
        width="110"
        alt="Loading Escape Gaming Arena"
      />
      <div className="skeleton" />
    </div>
  );
}
