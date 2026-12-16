import type { GuideEntry } from "../../shared/trip.js";

export function groupGuide(guide: GuideEntry[], kind: GuideEntry["kind"]): GuideEntry[] {
  return guide.filter((g) => g.kind === kind);
}

export function categories(entries: GuideEntry[]): string[] {
  const seen: string[] = [];
  for (const e of entries) if (e.category && !seen.includes(e.category)) seen.push(e.category);
  return ["Tutti", ...seen];
}

/** Escapes everything except a tiny whitelist of inline tags (<strong>, <em>, <br>). */
export function safeInlineHtml(html: string): string {
  return html
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/&lt;(\/?)(strong|em)&gt;/g, "<$1$2>")
    .replace(/&lt;br\s*\/?&gt;/g, "<br>");
}
