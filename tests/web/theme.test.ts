// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import {
  applyTheme,
  clearTheme,
  contrastRatio,
  DEFAULT_PAPER,
  fontStack,
  isUsableTheme,
  themed,
  stripeGradient,
} from "../../src/web/lib/theme.js";

const v = (el: HTMLElement, name: string) => el.style.getPropertyValue(name);

describe("applyTheme", () => {
  it("sets the colour variables", () => {
    const el = document.createElement("div");
    applyTheme(el, { primary: "#1a6b3c", accent: "#c9a227", eyebrow: "x" });
    expect(v(el, "--c-primary")).toBe("#1a6b3c");
    expect(v(el, "--c-accent")).toBe("#c9a227");
    expect(v(el, "--c-primary-deep")).toMatch(/^#[0-9a-f]{6}$/);
    expect(v(el, "--c-accent-soft")).toMatch(/^#[0-9a-f]{6}$/);
    expect(v(el, "--c-primary-deep")).not.toBe("#1a6b3c");
  });

  it("falls back to neutral defaults for the optional fields", () => {
    const el = document.createElement("div");
    const r = applyTheme(el, { primary: "#1a6b3c", accent: "#c9a227", eyebrow: "x" });
    expect(DEFAULT_PAPER).toBe("#F7F2E7");
    expect(v(el, "--c-paper")).toBe(DEFAULT_PAPER);
    expect(v(el, "--bg")).toBe(DEFAULT_PAPER);
    expect(v(el, "--font-display")).toBe(fontStack("fraunces"));
    expect(v(el, "--stripe")).toBe(stripeGradient(["#1a6b3c", "#c9a227"]));
    expect(r.motif).toBe("compass");
    expect(el.dataset.motif).toBe("compass");
    // Without a paper the app's own warm surfaces stay in charge.
    expect(v(el, "--card-alt")).toBe("");
    expect(v(el, "--border")).toBe("");
  });

  it("uses the place-specific fields when present", () => {
    const el = document.createElement("div");
    const r = applyTheme(el, {
      primary: "#1D4E89",
      accent: "#F2B705",
      eyebrow: "Olá",
      stripe: ["#F2B705", "#1D4E89", "#FFFFFF"],
      motif: "tram",
      displayFont: "playfair",
      paper: "#F3F5F7",
    });
    expect(v(el, "--c-paper")).toBe("#F3F5F7");
    // Surfaces follow the paper tint so a cool paper gets cool cards and borders.
    for (const k of ["--card", "--card-alt", "--border"]) expect(v(el, k)).toMatch(/^#[0-9a-f]{6}$/);
    expect(contrastRatio(v(el, "--border"), "#F3F5F7")).toBeGreaterThan(1.2);
    expect(v(el, "--font-display")).toBe(fontStack("playfair"));
    expect(v(el, "--font-display")).toContain("Playfair Display");
    expect(v(el, "--stripe")).toBe(stripeGradient(["#F2B705", "#1D4E89", "#FFFFFF"]));
    expect(r.motif).toBe("tram");
    expect(el.dataset.motif).toBe("tram");
  });

  it("keeps text colours at WCAG AA contrast even for light theme colours", () => {
    const el = document.createElement("div");
    for (const [primary, accent] of [
      ["#F4C430", "#FFE680"],
      ["#9AD0EC", "#FFFFFF"],
      ["#1C4532", "#B8860B"],
      ["#000000", "#000000"],
    ] as const) {
      applyTheme(el, { primary, accent, eyebrow: "" });
      // White text on primary-deep: hero, active chips, buttons.
      expect(contrastRatio(v(el, "--c-primary-deep"), "#ffffff")).toBeGreaterThanOrEqual(4.5);
      // Accent ink on accent soft: booked badges, callouts.
      expect(contrastRatio(v(el, "--c-accent-ink"), v(el, "--c-accent-soft"))).toBeGreaterThanOrEqual(4.5);
      // Accent-bright text on primary-deep: hero eyebrow.
      expect(contrastRatio(v(el, "--c-accent-bright"), v(el, "--c-primary-deep"))).toBeGreaterThanOrEqual(4.5);
      // Labels drawn on top of the raw primary/accent colours (map pins).
      expect(contrastRatio(v(el, "--c-on-primary"), primary)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(v(el, "--c-on-accent"), accent)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("clearTheme removes everything applyTheme set", () => {
    const el = document.createElement("div");
    applyTheme(el, { primary: "#1a6b3c", accent: "#c9a227", eyebrow: "x", paper: "#FFFFFF" });
    clearTheme(el);
    expect(el.getAttribute("style") ?? "").toBe("");
    expect(el.dataset.motif).toBeUndefined();
  });
});

describe("theme helpers", () => {
  it("contrastRatio follows WCAG", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1, 5);
  });

  it("stripeGradient makes hard-edged equal bands", () => {
    expect(stripeGradient(["#111111", "#222222"])).toBe(
      "linear-gradient(90deg, #111111 0% 50%, #222222 50% 100%)",
    );
  });

  it("fontStack always ends with a safe fallback", () => {
    expect(fontStack("fraunces")).toContain("Fraunces");
    expect(fontStack("space-grotesk")).toMatch(/sans-serif$/);
    expect(fontStack(undefined)).toBe(fontStack("fraunces"));
  });
});

describe("themed", () => {
  it("applies a usable theme", () => {
    const el = document.createElement("div");
    themed(el, { primary: "#1a6b3c", accent: "#c9a227", eyebrow: "x" });
    expect(v(el, "--c-primary")).toBe("#1a6b3c");
  });
  it("does not throw on a missing or broken theme and sets nothing", () => {
    const el = document.createElement("div");
    expect(() => themed(el, undefined as never)).not.toThrow();
    expect(() => themed(el, { primary: "green", accent: "", eyebrow: "x" })).not.toThrow();
    expect(v(el, "--c-primary")).toBe("");
  });
  it("isUsableTheme needs two hex colours", () => {
    expect(isUsableTheme({ primary: "#112233", accent: "#445566", eyebrow: "" })).toBe(true);
    expect(isUsableTheme({ primary: "#112233" })).toBe(false);
    expect(isUsableTheme(null)).toBe(false);
  });
  it("logs a broken theme once and clears the variables when switching usable to unusable", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const el = document.createElement("div");
    const a = themed(el, { primary: "#1a6b3c", accent: "#c9a227", eyebrow: "x" });
    a.update(undefined as never);
    a.update(undefined as never);
    expect(v(el, "--c-primary")).toBe("");
    expect(spy).toHaveBeenCalledTimes(1);
    a.update({ primary: "#112233", accent: "#445566", eyebrow: "x" });
    expect(v(el, "--c-primary")).toBe("#112233");
    a.destroy();
    expect(v(el, "--c-primary")).toBe("");
    spy.mockRestore();
  });
});

describe("stamp ink", () => {
  it.each([
    ["#1d4e89", "#E8B931", "#E8B931"], // readable accent is kept
    ["#1d4e89", "#1f5c9a", "#ffffff"], // accent too close to the primary
    ["#f3e9c8", "#f0dc9a", "#1a241f"], // pale primary: dark ink
  ])("on %s with accent %s is %s", (primary, accent, ink) => {
    const el = document.createElement("div");
    applyTheme(el, { primary, accent, eyebrow: "" });
    expect(v(el, "--c-stamp-ink")).toBe(ink);
    clearTheme(el);
    expect(v(el, "--c-stamp-ink")).toBe("");
  });

  it("a broken theme leaves the stamp in neutral colours", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const el = document.createElement("div");
    expect(() => themed(el, null as never)).not.toThrow();
    expect(v(el, "--c-stamp-ink")).toBe("");
    log.mockRestore();
  });
});

describe("postcard front", () => {
  const front = (primary: string, accent: string) => {
    const el = document.createElement("div");
    applyTheme(el, { primary, accent, eyebrow: "" });
    return { front: v(el, "--c-front"), dates: v(el, "--c-front-accent"), watermark: v(el, "--c-accent-bright") };
  };
  /** The watermark lies on the front at 14% opacity (Postcard.svelte). */
  const blend = (top: string, under: string) =>
    "#" + [1, 3, 5].map((i) => {
      const [a, b] = [top, under].map((h) => parseInt(h.slice(i, i + 2), 16)) as [number, number];
      return Math.round(a * 0.14 + b * 0.86).toString(16).padStart(2, "0");
    }).join("");
  it("is the trip's own colour when light text reads on it", () => {
    expect(front("#1C4532", "#B8860B").front).toBe("#1C4532");
    expect(front("#1d4e89", "#f2b705").front).toBe("#1d4e89");
    expect(front("#c8102e", "#f2b705").front).toBe("#c8102e");
    expect(front("#1a6b3c", "#c9a227").front).toBe("#1a6b3c");
  });
  it.each(["#f3e9c8", "#ffffff", "#e8743b", "#7fb7be", "#ffd400", "#808080", "#000000", "#1C4532"])(
    "keeps every text readable on %s, also where it crosses the watermark",
    (primary) => {
      for (const accent of ["#B8860B", "#000000", "#ffffff", "#d7263d", primary]) {
        const c = front(primary, accent);
        for (const text of ["#f8f5ee", c.dates])
          for (const bg of [c.front, blend(c.watermark, c.front)]) expect(contrastRatio(text, bg)).toBeGreaterThanOrEqual(4.5);
      }
    },
  );
});
