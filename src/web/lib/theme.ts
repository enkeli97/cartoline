import type { TripPlan } from "../../shared/trip.js";

function parse(hex: string): [number, number, number] {
  let h = hex.replace("#", "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mixes `hex` toward `target` (0..255 per channel) by `amount` (0..1). */
function mix(hex: string, target: number, amount: number): string {
  return (
    "#" +
    parse(hex)
      .map((c) => Math.round(c + (target - c) * amount).toString(16).padStart(2, "0"))
      .join("")
  );
}

export function applyTheme(el: HTMLElement, theme: TripPlan["theme"]): void {
  el.style.setProperty("--c-primary", theme.primary);
  el.style.setProperty("--c-accent", theme.accent);
  el.style.setProperty("--c-primary-deep", mix(theme.primary, 0, 0.35));
  el.style.setProperty("--c-accent-soft", mix(theme.accent, 255, 0.82));
  el.style.setProperty("--c-primary-soft", mix(theme.primary, 255, 0.88));
  el.style.setProperty("--c-accent-bright", mix(theme.accent, 255, 0.2));
  el.style.setProperty("--c-accent-ink", mix(theme.accent, 0, 0.6));
}
