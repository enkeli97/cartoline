import type { GuideEntry } from "../../shared/trip.js";

export function groupGuide(guide: GuideEntry[], kind: GuideEntry["kind"]): GuideEntry[] {
  return guide.filter((g) => g.kind === kind);
}

export function categories(entries: GuideEntry[]): string[] {
  const seen: string[] = [];
  for (const e of entries) if (e.category && !seen.includes(e.category)) seen.push(e.category);
  return ["Tutti", ...seen];
}

/** Keeps the selected category if it still exists, otherwise falls back to «Tutti». */
export function validFilter(filter: string, cats: string[]): string {
  return cats.includes(filter) ? filter : "Tutti";
}
