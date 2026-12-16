import type { TripPlan } from "../../shared/trip.js";

type Dated = Pick<TripPlan, "id" | "startDate" | "endDate" | "status">;

export type Featured<T extends Dated> = { trip: T; kind: "ongoing" | "upcoming"; label: string };

const utc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));

/** Whole calendar days from `a` to `b` (YYYY-MM-DD), DST-proof. */
export function daysBetween(a: string, b: string): number {
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** The device's local calendar date as YYYY-MM-DD. */
export function localISODate(now: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

export function countdownLabel(days: number): string {
  if (days <= 0) return "Si parte oggi";
  if (days === 1) return "Si parte domani";
  return `Tra ${days} giorni`;
}

/**
 * The trip to show on top of the home: the one under way (by its dates, or
 * marked "ongoing"), else the nearest upcoming one with a countdown. Ideas and
 * finished trips are never featured.
 */
export function featuredTrip<T extends Dated>(trips: T[], today: string): Featured<T> | null {
  const live = trips.filter((t) => t.status !== "idea" && t.status !== "done");
  const byStart = (a: T, b: T) => a.startDate.localeCompare(b.startDate);

  const inDates = live.filter((t) => t.startDate <= today && today <= t.endDate).sort(byStart)[0];
  if (inDates) {
    const n = daysBetween(inDates.startDate, today) + 1;
    const total = daysBetween(inDates.startDate, inDates.endDate) + 1;
    return { trip: inDates, kind: "ongoing", label: `In viaggio · giorno ${n} di ${total}` };
  }
  const marked = live.filter((t) => t.status === "ongoing").sort(byStart)[0];
  if (marked) return { trip: marked, kind: "ongoing", label: "In viaggio" };

  const next = live.filter((t) => t.startDate > today).sort(byStart)[0];
  if (next) return { trip: next, kind: "upcoming", label: countdownLabel(daysBetween(today, next.startDate)) };
  return null;
}

const SECTIONS: { title: string; status: TripPlan["status"] }[] = [
  { title: "In corso", status: "ongoing" },
  { title: "Prossimi", status: "planned" },
  { title: "Passati", status: "done" },
  { title: "Idee", status: "idea" },
];

/**
 * The section a trip belongs to. A trip still marked "planned" whose dates
 * have passed is shown as past, and one whose dates are running as in progress.
 */
export function effectiveStatus(t: Dated, today: string): TripPlan["status"] {
  if (t.status === "planned") {
    if (t.endDate < today) return "done";
    if (t.startDate <= today) return "ongoing";
  }
  return t.status;
}

/** Non-empty sections in a fixed order, without the featured trip; upcoming trips nearest first, past ones newest first. */
export function tripSections<T extends Dated>(
  trips: T[],
  featuredId: string | null,
  today: string = localISODate(),
): { title: string; status: TripPlan["status"]; trips: T[] }[] {
  return SECTIONS.map((s) => {
    const list = trips.filter((t) => effectiveStatus(t, today) === s.status && t.id !== featuredId);
    if (s.status === "planned" || s.status === "ongoing") list.sort((a, b) => a.startDate.localeCompare(b.startDate));
    if (s.status === "done") list.sort((a, b) => b.startDate.localeCompare(a.startDate));
    return { ...s, trips: list };
  }).filter((s) => s.trips.length > 0);
}
