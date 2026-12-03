const tones: Record<string, string> = {
  paid: "positive",
  received: "positive",
  verified: "positive",
  confirmed: "positive",
  ready: "cyan",
  "ready for pickup": "cyan",
  "rental active": "live",
  "return due": "warning",
  overdue: "orange",
  returned: "positive",
  expired: "muted-red",
  "pending payment": "warning",
  "active session": "positive",
  "accepted by provider": "positive",
  "no payment required": "positive",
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
  refunded: "orange",
  "limited data": "warning",
  "gateway setup required": "warning",
  "check availability": "positive",
  unavailable: "muted",
  started: "positive",
  rescheduled: "live",
};
const labels: Record<string, string> = {
  received: "Paid",
  "no payment required": "No payment required",
  started: "Active session",
  outside_window: "Outside time window",
  wrong_time: "Outside time window",
  resource_unavailable: "Display unavailable",
};
export function StatusPill({ value }: { value: string }) {
  const key = value.trim().toLowerCase();
  return (
    <span
      className={"status-chip tone-" + (tones[key] ?? "muted")}
      data-active={
        ["started", "active session", "rental active", "finishing"].includes(
          key,
        ) || undefined
      }
    >
      {labels[key] ?? value.replaceAll("_", " ")}
    </span>
  );
}
