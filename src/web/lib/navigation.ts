import type { Day } from "../../shared/trip.js";
import { formatDayChip } from "./format.js";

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
