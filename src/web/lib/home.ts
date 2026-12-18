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

/**
 * The trip to show on top of the home: the one under way (by its dates, or
 * marked "ongoing"), else the nearest upcoming one with a countdown. Ideas and
 * finished trips are never featured. Uses the same status rule as the sections.
 */
export function featuredTrip<T extends Dated>(trips: T[], today: string): Featured<T> | null {
  const byStart = (a: T, b: T) => a.startDate.localeCompare(b.startDate);
  const running = trips.filter((t) => effectiveStatus(t, today) === "ongoing").sort(byStart);

  const inDates = running.find((t) => t.startDate <= today && today <= t.endDate);
  if (inDates) {
    const n = daysBetween(inDates.startDate, today) + 1;
    const total = daysBetween(inDates.startDate, inDates.endDate) + 1;
    return { trip: inDates, kind: "ongoing", label: `In viaggio · giorno ${n} di ${total}` };
  }
  if (running[0]) return { trip: running[0], kind: "ongoing", label: "In viaggio" };

  const next = trips.filter((t) => effectiveStatus(t, today) === "planned").sort(byStart)[0];
  if (next) return { trip: next, kind: "upcoming", label: countdownLabel(daysBetween(today, next.startDate)) };
  return null;
}

/** Past trips and ideas share a section, so the table of postcards fills up even with a few trips. */
const SECTIONS: { title: string; statuses: TripPlan["status"][] }[] = [
  { title: "In corso", statuses: ["ongoing"] },
  { title: "Prossimi", statuses: ["planned"] },
  { title: "Passati e idee", statuses: ["done", "idea"] },
];
/** Titles of the shared section when it holds only one kind. */
const SINGLE: Partial<Record<TripPlan["status"], string>> = { done: "Passati", idea: "Idee" };

/**
 * Non-empty sections in a fixed order, without the featured trip; upcoming trips nearest first, past ones newest
 * first, then the ideas. `id` is the section's first possible status.
 */
export function tripSections<T extends Dated>(
  trips: T[],
  featuredId: string | null,
  today: string = localISODate(),
): { id: TripPlan["status"]; title: string; trips: T[] }[] {
  return SECTIONS.map(({ title, statuses }) => {
    const groups = statuses.map((status) => {
      const list = trips.filter((t) => effectiveStatus(t, today) === status && t.id !== featuredId);
      if (status === "planned" || status === "ongoing") list.sort((a, b) => a.startDate.localeCompare(b.startDate));
      if (status === "done") list.sort((a, b) => b.startDate.localeCompare(a.startDate));
      return { status, list };
    }).filter((g) => g.list.length > 0);
    const only = groups.length === 1 ? SINGLE[groups[0]!.status] : undefined;
    return { id: statuses[0]!, title: only ?? title, trips: groups.flatMap((g) => g.list) };
  }).filter((s) => s.trips.length > 0);
}
