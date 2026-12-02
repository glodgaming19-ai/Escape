export default function Loading() {
  return (
    <div className="route-loading" role="status">
      <img src="/escape-icon.png" alt="" width={31} height={31} />
      <span>Loading Escape</span>
      <i aria-hidden="true" />
    </div>
  );
}
