import type { Day, TripPlan } from "../../shared/trip.js";
import { formatDateRange, formatDayChip } from "./format.js";
import { effectiveStatus } from "./home.js";

export type NavItem = { id: string; label: string };
export type DayEntry = { id: string; short: string; title: string };
export type PhoneTab = "oggi" | "giorni" | "guida" | "altro";

export const GUIDE_SECTIONS: NavItem[] = [
  { id: "food", label: "Cibo" },
  { id: "art", label: "Arte" },
  { id: "history", label: "Storia" },
  { id: "tips", label: "Consigli" },
];

export const TRIP_SECTIONS: NavItem[] = [
  { id: "info", label: "Info & prenotazioni" },
  { id: "diary", label: "Diario" },
  { id: "history-log", label: "Modifiche" },
];

export function dayEntries(days: Pick<Day, "id" | "date" | "title">[]): DayEntry[] {
  return days.map((d) => ({ id: `day:${d.id}`, short: formatDayChip(d), title: d.title }));
}

/** The day whose date is `today` (YYYY-MM-DD), or null outside the trip days. */
export function todayDayId(days: Pick<Day, "id" | "date">[], today: string): string | null {
  return days.find((d) => d.date === today)?.id ?? null;
}

export function phoneTabs(days: Pick<Day, "id" | "date">[], today: string): PhoneTab[] {
  return todayDayId(days, today) ? ["oggi", "giorni", "guida", "altro"] : ["giorni", "guida", "altro"];
}

/** Top-bar name of a section; "" when unknown. */
export function sectionTitle(section: string, days: Pick<Day, "id" | "title">[]): string {
  if (section.startsWith("day:")) return days.find((d) => d.id === section.slice(4))?.title ?? "";
  return [...GUIDE_SECTIONS, ...TRIP_SECTIONS].find((s) => s.id === section)?.label ?? "";
}

export function landingSection(days: Pick<Day, "id" | "date">[], today: string): string {
  const id = todayDayId(days, today);
  return id ? `day:${id}` : "info";
}

/** Which phone tab a section belongs to; "oggi" only when the section is today's day and that tab exists. */
export function activeTab(section: string, days: Pick<Day, "id" | "date">[], today: string): PhoneTab | null {
  if (section.startsWith("day:")) return section.slice(4) === todayDayId(days, today) ? "oggi" : "giorni";
  if (GUIDE_SECTIONS.some((s) => s.id === section)) return "guida";
  if (TRIP_SECTIONS.some((s) => s.id === section)) return "altro";
  return null;
}

const STATUS_LABELS: Record<TripPlan["status"], string> = {
  idea: "Idea",
  planned: "In programma",
  ongoing: "In corso",
  done: "Concluso",
};

/** "10 – 12 dic 2026 · In corso": dates and the status by the device date (see effectiveStatus). */
export function tripDatesLine(trip: Pick<TripPlan, "id" | "startDate" | "endDate" | "status">, today: string): string {
  return `${formatDateRange(trip.startDate, trip.endDate)} · ${STATUS_LABELS[effectiveStatus(trip, today)]}`;
}
