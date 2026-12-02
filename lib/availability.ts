import { ist } from "./content";

export type Slot = {
  starts_at: string;
  ends_at: string;
  state: string;
  total: number;
  reason?: string;
};
export type Availability = {
  day: string;
  mode: "session" | "rental";
  periodStart?: string;
  periodEnd?: string;
  open?: number | null;
  close?: number | null;
  returnOpen?: number | null;
  returnClose?: number | null;
  reason: string | null;
  slots: Slot[];
  next?: Availability | null;
};

const dateLabel = (day: string, year = false) =>
  new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    ...(year ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(day + "T00:00:00Z"));

export function availabilityMessage(
  reason?: string | null,
  day?: Availability,
) {
  switch (reason) {
    case "outside_period":
      if (day?.periodStart && day?.periodEnd) {
        const period =
          dateLabel(
            day.periodStart,
            day.periodStart.slice(0, 4) !== day.periodEnd.slice(0, 4),
          ) +
          " to " +
          dateLabel(day.periodEnd, true);
        return (
          (day.mode === "rental"
            ? "Take-home pickup is available from "
            : "Escape Gaming Arena is available from ") +
          period +
          ". Please select a date within this period."
        );
      }
      return "This date is outside the operating period. Select a date in the booking calendar.";
    case "closed":
      return "The arena is closed for this package on the selected date. Choose an open date.";
    case "outside_hours":
      return day?.mode === "rental"
        ? "This time is outside the pickup hours. Choose a pickup time within the window."
        : "This time is outside operating hours. Choose a time within the opening window.";
    case "return_hours":
      return "The expected return falls outside return hours. Choose a different pickup time.";
    case "duration":
      return "The package does not fit within the remaining operating hours. Choose an earlier time or a shorter package.";
    case "booked":
      return "All slots for this package are booked on this date. Check the next available slot.";
    case "package_unavailable":
      return "This package is unavailable on the selected date. Choose another package or date.";
    case "rented":
      return "The PS5 is reserved for a take-home rental or awaiting return. Choose another date or try Minecraft.";
    case "past":
      return "The selected time has already passed. Choose a future slot.";
    case "advance_limit":
      return "This date is beyond the current advance booking window. Choose an earlier date.";
    default:
      return "This time conflicts with a reservation. Refresh the available times and choose another slot.";
  }
}

export function calendarStatus(reason: string | null) {
  switch (reason) {
    case null:
      return "Available";
    case "booked":
      return "Fully booked";
    case "closed":
      return "Closed";
    case "rented":
      return "PS5 reserved";
    case "past":
      return "Past";
    default:
      return "Unavailable";
  }
}

function minuteLabel(minute: number) {
  if (minute === 1440) return "12:00 am (next day)";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(2026, 0, 1, 0, minute)));
}

export function hoursLabel(day?: Availability) {
  if (day?.open == null || day.close == null) return "";
  const window =
    minuteLabel(day.open) + " – " + minuteLabel(day.close) + " IST";
  if (
    day.mode !== "rental" ||
    day.returnOpen == null ||
    day.returnClose == null
  )
    return "Operating hours " + window;
  return (
    "Pickup hours " +
    window +
    " · Return hours " +
    minuteLabel(day.returnOpen) +
    " – " +
    minuteLabel(day.returnClose) +
    " IST"
  );
}

export function rentalStatus(
  booking: {
    status: string;
    payment: string;
    ends_at: string;
    rental_collected_at?: string | null;
    rental_returned_at?: string | null;
  },
  now = Date.now(),
) {
  if (booking.rental_returned_at) return "Returned";
  if (booking.rental_collected_at) {
    const remaining = Date.parse(booking.ends_at) - now;
    if (remaining <= 0) return "Overdue";
    if (remaining <= 60 * 60 * 1000) return "Return due";
    return "Rental active";
  }
  if (
    ["cancelled", "expired", "no-show", "rejected"].includes(booking.status) ||
    booking.payment === "refunded"
  )
    return "Cancelled";
  if (booking.payment !== "received") return "Pending payment";
  if (booking.status === "ready") return "Ready for pickup";
  return "Confirmed";
}

export function nextSlotLabel(day?: Availability | null) {
  const slot = day?.slots[0];
  return slot ? ist(slot.starts_at) + " IST" : "";
}
