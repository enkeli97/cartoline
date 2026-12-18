import type { DisplayFont, MotifName, Theme } from "../../shared/trip.js";
import { motifFor } from "./motifs.js";

/** Warm off-white page tint used when a trip sets no `paper`. */
export const DEFAULT_PAPER = "#F7F2E7";
const INK = "#1a241f";
const WHITE = "#ffffff";
/** Light text on a postcard front (Postcard.svelte). */
const FRONT_TEXT = "#f8f5ee";
/** Opacity of the motif watermark on the front (Postcard.svelte). */
const WATERMARK = 0.14;

type RGB = [number, number, number];

function parse(hex: string): RGB {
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

function luminance(hex: string): number {
  const [r, g, b] = parse(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as RGB;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG 2 contrast ratio between two #rrggbb colours (1..21). */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Moves `hex` toward black (target 0) or white (255) in small steps until it reaches `ratio` against `bg`. */
function reach(hex: string, bg: string, target: 0 | 255, ratio = 4.5): string {
  let c = hex;
  for (let i = 1; i <= 20 && contrastRatio(c, bg) < ratio; i++) c = mix(hex, target, i / 20);
  return c;
}

/** `top` at `alpha` opacity over `under`. */
function blend(top: string, under: string, alpha: number): string {
  const b = parse(under);
  return "#" + parse(top).map((c, i) => Math.round(c * alpha + b[i]! * (1 - alpha)).toString(16).padStart(2, "0")).join("");
}

/** The primary, darkened only until light text reads on it (AA), also where it crosses the watermark. */
function postcardFront(primary: string, watermark: string): string {
  let c = primary;
  for (let i = 1; i <= 20 && contrastRatio(FRONT_TEXT, blend(watermark, c, WATERMARK)) < 4.5; i++) c = mix(primary, 0, i / 20);
  return c;
}

/** Ink or white, whichever reads better on `bg`. */
function onColor(bg: string): string {
  return contrastRatio(WHITE, bg) >= contrastRatio(INK, bg) ? WHITE : INK;
}

/** Every family is declared in styles/fonts.css. */
export const FONT_STACKS: Record<DisplayFont, string> = {
  fraunces: "'Fraunces', Georgia, serif",
  playfair: "'Playfair Display', Georgia, serif",
  cormorant: "'Cormorant Garamond', Garamond, Georgia, serif",
  "dm-serif": "'DM Serif Display', Georgia, serif",
  "space-grotesk": "'Space Grotesk', 'DM Sans', system-ui, sans-serif",
  archivo: "'Archivo', 'DM Sans', system-ui, sans-serif",
};

export function fontStack(name: DisplayFont | undefined): string {
  return FONT_STACKS[name ?? "fraunces"] ?? FONT_STACKS.fraunces;
}

/** Equal hard-edged bands, left to right. */
export function stripeGradient(colors: string[]): string {
  const n = colors.length;
  const pct = (i: number) => `${Math.round((i / n) * 10000) / 100}%`;
  return `linear-gradient(90deg, ${colors.map((c, i) => `${c} ${pct(i)} ${pct(i + 1)}`).join(", ")})`;
}

const VARS = [
  "--c-primary", "--c-accent", "--c-primary-deep", "--c-accent-soft", "--c-primary-soft", "--c-accent-bright",
  "--c-accent-ink", "--c-on-primary", "--c-on-accent", "--c-paper", "--bg", "--font-display", "--stripe",
  "--c-stamp-ink", "--c-front", "--c-front-accent",
] as const;
/** Surfaces derived from `paper`; only set when the trip has one, else base.css keeps its warm defaults. */
const PAPER_VARS = ["--card", "--card-alt", "--border"] as const;

export type ResolvedTheme = { motif: MotifName; primaryDeep: string };

/**
 * Sets the trip's CSS variables on `el`. Derived text colours are pushed until
 * they meet WCAG AA (4.5:1) so any primary/accent pair stays readable.
 * Missing optional fields fall back to neutral defaults.
 */
export function applyTheme(el: HTMLElement, theme: Theme): ResolvedTheme {
  const { primary, accent } = theme;
  const paper = theme.paper ?? DEFAULT_PAPER;
  const primaryDeep = reach(mix(primary, 0, 0.35), WHITE, 0);
  const accentSoft = mix(accent, 255, 0.82);
  const accentBright = reach(mix(accent, 255, 0.2), primaryDeep, 255);
  const front = postcardFront(primary, accentBright);
  const motif = motifFor(theme.motif).name;
  const set: Record<(typeof VARS)[number], string> = {
    "--c-primary": primary,
    "--c-accent": accent,
    "--c-primary-deep": primaryDeep,
    "--c-accent-soft": accentSoft,
    "--c-primary-soft": mix(primary, 255, 0.88),
    "--c-accent-bright": accentBright,
    "--c-accent-ink": reach(mix(accent, 0, 0.6), accentSoft, 0),
    "--c-on-primary": onColor(primary),
    "--c-on-accent": onColor(accent),
    // The motif on the stamp: 3:1 is the WCAG level for graphics.
    "--c-stamp-ink": contrastRatio(accent, primary) >= 3 ? accent : onColor(primary),
    "--c-front": front,
    "--c-front-accent": reach(mix(accent, 255, 0.45), blend(accentBright, front, WATERMARK), 255),
    "--c-paper": paper,
    "--bg": paper,
    "--font-display": fontStack(theme.displayFont),
    "--stripe": stripeGradient(theme.stripe ?? [primary, accent]),
  };
  for (const k of VARS) el.style.setProperty(k, set[k]);
  if (theme.paper) {
    el.style.setProperty("--card", mix(paper, 255, 0.6));
    el.style.setProperty("--card-alt", mix(paper, 0, 0.045));
    el.style.setProperty("--border", mix(paper, 0, 0.13));
  } else {
    for (const k of PAPER_VARS) el.style.removeProperty(k);
  }
  el.dataset.motif = motif;
  return { motif, primaryDeep };
}

/** Removes everything `applyTheme` set, back to the app's neutral look. */
export function clearTheme(el: HTMLElement): void {
  for (const k of [...VARS, ...PAPER_VARS]) el.style.removeProperty(k);
  delete el.dataset.motif;
  if (el.getAttribute("style") === "") el.removeAttribute("style");
}

const HEX = /^#[0-9a-fA-F]{6}$/;

/** True when the theme has the two colours everything else is derived from. */
export function isUsableTheme(theme: Partial<Theme> | null | undefined): theme is Theme {
  return !!theme && HEX.test(theme.primary ?? "") && HEX.test(theme.accent ?? "");
}

/**
 * Svelte action: scope a trip's theme to one element (e.g. a card on the home).
 * A missing or broken theme leaves the element in the app's neutral colours
 * instead of throwing and taking the whole list down.
 */
export function themed(el: HTMLElement, theme: Theme): { update: (t: Theme) => void; destroy: () => void } {
  let logged = false;
  const apply = (t: Theme) => {
    if (isUsableTheme(t)) {
      logged = false;
      applyTheme(el, t);
      return;
    }
    clearTheme(el);
    if (!logged) console.error("themed: missing or invalid trip theme, using neutral colours", t);
    logged = true;
  };
  apply(theme);
  return { update: apply, destroy: () => clearTheme(el) };
}
