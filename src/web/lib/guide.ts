import type { GuideEntry } from "../../shared/trip.js";

export function groupGuide(guide: GuideEntry[], kind: GuideEntry["kind"]): GuideEntry[] {
  return guide.filter((g) => g.kind === kind);
}

export function categories(entries: GuideEntry[]): string[] {
  const seen: string[] = [];
  for (const e of entries) if (e.category && !seen.includes(e.category)) seen.push(e.category);
  return ["Tutti", ...seen];
}

/** Filter chips are worth showing only with more than one real category (`cats` includes «Tutti»). */
export function showFilters(cats: string[]): boolean {
  return cats.length > 2;
}

/** Keeps the selected category if it still exists, otherwise falls back to «Tutti». */
export function validFilter(filter: string, cats: string[]): string {
  return cats.includes(filter) ? filter : "Tutti";
}
