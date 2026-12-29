export function SlotSearch({
  label = "Checking available time slots…",
}: {
  label?: string;
}) {
  return (
    <div className="slot-search" role="status">
      <span className="slot-radar" aria-hidden="true" />
      <span>{label}</span>
      <div className="slot-placeholders" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <i key={index} />
        ))}
      </div>
    </div>
  );
}
