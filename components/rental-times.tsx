import { duration, ist } from "../lib/content";

export function RentalTimeFields({
  start,
  end,
  minutes,
}: {
  start: string;
  end: string;
  minutes: number;
}) {
  return (
    <>
      <dt>Scheduled pickup (IST)</dt>
      <dd>{ist(start)}</dd>
      <dt>Expected return (IST)</dt>
      <dd>{ist(end)}</dd>
      <dt>Rental duration</dt>
      <dd>{duration(minutes)}</dd>
    </>
  );
}
