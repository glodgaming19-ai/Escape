const tones: Record<string, string> = {
  paid: "positive",
  received: "positive",
  verified: "positive",
  confirmed: "positive",
  ready: "positive",
  activated: "positive",
  valid: "positive",
  active: "positive",
  published: "positive",
  sent: "positive",
  completed: "live",
  "data connected": "positive",
  "gateway configured": "positive",
  enabled: "positive",
  unpaid: "negative",
  failed: "negative",
  cancelled: "negative",
  rejected: "negative",
  "no-show": "negative",
  invalid: "negative",
  resource_unavailable: "negative",
  pending: "warning",
  "pending confirmation": "warning",
  available: "positive",
  unread: "warning",
  wrong_time: "warning",
  outside_window: "warning",
  paused: "warning",
  finishing: "warning",
  "under review": "review",
  review: "review",
  refunded: "warning",
  "limited data": "warning",
  "gateway setup required": "warning",
  "check availability": "positive",
  unavailable: "muted",
  started: "live",
  rescheduled: "live",
};
const labels: Record<string, string> = {
  received: "Paid",
  started: "Live",
  outside_window: "Outside time window",
  wrong_time: "Outside time window",
  resource_unavailable: "Display unavailable",
};
export function StatusPill({ value }: { value: string }) {
  return (
    <span className={"status-chip tone-" + (tones[value] ?? "muted")}>
      {labels[value] ?? value.replaceAll("_", " ")}
    </span>
  );
}
