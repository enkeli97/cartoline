# Cartoline — Plan 8: brand identity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cartoline gets its own logo, app icon and frame identity, and the home becomes a table of postcards, one per trip, each still in the colours of its place.

**Architecture:** Frame tokens live in `src/web/styles/tokens.css`, apart from the trip theme variables set by `applyTheme`. One `Postcard.svelte` (with a `large` variant) replaces `TripCard` and the featured card; `Stamp.svelte` and `Postmark.svelte` draw on top of it. Every decision that can be computed (tilt, postmark text, stamp colour) is a pure, tested function in `src/web/lib`.

**Tech Stack:** Svelte 5 (runes), Vite, TypeScript strict, Vitest (jsdom for DOM helpers), svelte-check; Hono for the OAuth pages.

**Spec:** `docs/superpowers/specs/2026-12-17-brand-identity-design.md`. Visual reference: `docs/superpowers/specs/2026-12-17-brand-identity-mockup.html`, **option B only** (stamp, postmark, tilt, idea card). It is a fragment: open it in a browser.

**Start condition:** #58 is merged. It moves styles out of `base.css`, so find the selectors named below by name; they may already live in a component.

**Branches:** one per issue, from `main`, created with `gh issue develop`. Order: Task 1 first; Tasks 2, 5 and 6 can run in parallel after it; Task 3 after Task 1; Task 4 after Task 3. The spec, its mockup and this plan are committed on the Task 1 branch.

## Global Constraints

- User-visible text Italian; code, identifiers, comments, commits and docs English.
- Frame colours, exact: paper `#F7F2E7`, night blue `#1F3642`, postmark red `#B5452F`, airmail blue `#3C5A99`, airmail red `#C8423B` (stripe only).
- Frame tokens are used only by frame UI (home, its empty and loading states, OAuth pages, the home link). Never recolour the logo with a trip theme. Never put the airmail stripe on a postcard or a trip page.
- No change to `src/shared/trip.ts`, the API, the MCP tools, the database, or hash routes.
- No new dependency, runtime or dev. Nothing generates images at build time.
- `.claude/rules/web-ui.md` stays binding: tap targets ≥ 44 px, safe areas, 390 px check, no `{@html}` except `renderRichText`.
- Breakpoints: phone `< 768px`, tablet `768–1023px`, desktop `min-width: 1024px`.
- Before every commit: `npm run typecheck && npm run check:web && npm test && npm run build`, all clean. Commits end with `(Refs #n)`, the last one with `(Closes #n)`.

## Review Focus

1. A trip with an empty `destination`, or a very long place name: the postmark still shows a short, readable name. Test in Task 4.
2. A trip whose accent is close to its primary, or whose primary is very pale: the motif on the stamp stays visible. Test in Task 4.
3. A trip with a missing or broken theme: its postcard shows in neutral colours and the rest of the home still loads. Test in Task 4.
4. A long trip title on a 390 px phone: the postcard grows in height; no text is cut or covered by the stamp. Browser check in Task 3, repeated in Task 4 with the stamp.
5. The logo drawn in five places drifts after a later edit. Test in Task 1, extended in Tasks 2 and 5.

## File map

| File | Responsibility | Task |
|---|---|---|
| `src/web/styles/tokens.css` | frame tokens | 1 |
| `src/web/public/brand/logo.svg` | logo, source of truth | 1 |
| `src/web/components/BrandMark.svelte` | logo in the web app | 1 |
| `docs/brand.md` | brand guide | 1, 2 |
| `tests/web/brand.test.ts` | logo copies identical, manifest and icons valid | 1, 2, 5 |
| `src/web/public/` icons, `manifest.webmanifest` | installable app | 2 |
| `src/web/lib/postcard.ts` | tilt, postmark text | 3, 4 |
| `src/web/components/Postcard.svelte` | a trip as a postcard (replaces `TripCard.svelte`) | 3, 4 |
| `src/web/views/TripList.svelte` | home: header, layout, states | 3 |
| `src/web/components/Stamp.svelte`, `Postmark.svelte` | stamp and cancellation | 4 |
| `src/web/lib/theme.ts` | paper default; stamp ink variable | 1, 4 |
| `src/server/oauth/login-page.ts` | branded login and error pages | 5 |
| `Sidebar.svelte`, `NavSheet.svelte` | logo on the way home | 6 |

---

### Task 1: Palette, logo and brand guide (#76)

**Files:**
- Create: `src/web/public/brand/logo.svg`, `src/web/components/BrandMark.svelte`, `docs/brand.md`, `tests/web/brand.test.ts`
- Modify: `src/web/styles/tokens.css`, `src/web/styles/base.css`, `src/web/lib/theme.ts`, `src/web/index.html`, `tests/web/theme.test.ts`, `.claude/rules/web-ui.md`, `CLAUDE.md`

**Interfaces:**
- Produces: CSS variables `--brand-paper`, `--brand-ink`, `--brand-red`, `--brand-blue`, `--airmail`; `<BrandMark size={number} label={string | undefined} />`; the logo group, byte-for-byte reusable apart from whitespace; in `tests/web/brand.test.ts`, the helper `logoGroup(file: string): string`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/web/brand.test.ts
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** The logo drawing in `file`, whitespace collapsed. */
function logoGroup(file: string): string {
  const m = readFileSync(file, "utf8").match(/<g transform="rotate\(-7 32 32\)">[\s\S]*?<\/g>/);
  if (!m) throw new Error(`no logo in ${file}`);
  return m[0].replace(/\s+/g, " ").replace(/> </g, "><");
}
const SOURCE = "src/web/public/brand/logo.svg";

it.each(["src/web/components/BrandMark.svelte"])("%s draws the same logo as logo.svg", (file) => {
  expect(logoGroup(file)).toBe(logoGroup(SOURCE));
});
```

In `tests/web/theme.test.ts` add `expect(DEFAULT_PAPER).toBe("#F7F2E7")`.

- [ ] **Step 2: Run them**

Run: `npx vitest run tests/web/brand.test.ts tests/web/theme.test.ts`
Expected: FAIL, missing `BrandMark.svelte` and `#F5F1E8` instead of `#F7F2E7`.

- [ ] **Step 3: Create `logo.svg`** with exactly this drawing

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <g transform="rotate(-7 32 32)">
    <rect x="6" y="14" width="52" height="36" rx="3" fill="#fff" stroke="#1F3642" stroke-width="3"/>
    <path d="M34 21v22" stroke="#1F3642" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M39 36h13 M39 42h10" stroke="#1F3642" stroke-width="2.4" stroke-linecap="round"/>
    <rect x="43" y="19" width="10" height="11" rx="1" fill="#B5452F"/>
    <path d="M12 27q3.5-3.5 7 0t7 0 M12 35q3.5-3.5 7 0t7 0" fill="none" stroke="#3C5A99" stroke-width="2.6" stroke-linecap="round"/>
  </g>
</svg>
```

- [ ] **Step 4: Create `BrandMark.svelte`**

Props `{ size = 40, label }: { size?: number; label?: string }`. Inline SVG, same group. With `label`: `role="img"` and `aria-label={label}`. Without: `aria-hidden="true"`. Always `focusable="false"` and `flex: none`.

- [ ] **Step 5: Add the tokens and move the paper**

In `tokens.css`, under a comment saying they belong to frame UI only:

```css
--brand-paper: #F7F2E7;
--brand-ink: #1F3642;
--brand-red: #B5452F;
--brand-blue: #3C5A99;
--airmail: repeating-linear-gradient(135deg, #C8423B 0 9px, transparent 9px 13px, #3C5A99 13px 22px, transparent 22px 26px);
```

`DEFAULT_PAPER` in `theme.ts`, and `--c-paper` and `--bg` in `base.css`, become `#F7F2E7`. Leave the `#F5F1E8` caption text of the lightbox alone: it is not a paper.

- [ ] **Step 6: Load Fraunces italic**

In `index.html` the Fraunces part of the Google Fonts URL becomes `family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;0,9..144,700;1,9..144,500`.

- [ ] **Step 7: Write the guide and the rules**

`docs/brand.md` sections: Intent; Frame and trips; Palette; Airmail stripe; Type and lockup; Logo do and don't. Content from spec 1, 5.1, 5.2 and 5.7. In `.claude/rules/web-ui.md`, extend the "Look" rule: frame tokens (`--brand-*`, `--airmail`) only in frame UI, never on themed trip pages. In `CLAUDE.md`, add a link to `docs/brand.md`.

- [ ] **Step 8: Verify and commit**

Run the four checks from Global Constraints; expected: all clean.
Commit: `feat(web): add the Cartoline palette, logo and brand guide (Closes #76)`

---

### Task 2: App icon, manifest and favicon (#77)

**Files:**
- Create in `src/web/public/`: `brand/app-icon.svg`, `favicon.svg`, `favicon-32.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `manifest.webmanifest`
- Modify: `src/web/index.html`, `docs/brand.md`, `tests/web/brand.test.ts`

**Interfaces:**
- Consumes: the logo group and `logoGroup` from Task 1.
- Produces: `/manifest.webmanifest` and the icon paths above, which #27 will reuse.

- [ ] **Step 1: Write the failing tests** in `tests/web/brand.test.ts`

Add `src/web/public/favicon.svg` and `src/web/public/brand/app-icon.svg` to the `it.each` list, then:

```ts
const PUBLIC = "src/web/public";
const pngSize = (name: string) => {
  const b = readFileSync(`${PUBLIC}/${name}`);
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

it("every icon has its declared size", () => {
  const m = JSON.parse(readFileSync(`${PUBLIC}/manifest.webmanifest`, "utf8"));
  expect(m).toMatchObject({
    name: "Cartoline", short_name: "Cartoline", lang: "it", start_url: "/", display: "standalone",
    background_color: "#F7F2E7", theme_color: "#F7F2E7",
  });
  expect(m.icons.map((i: { src: string; purpose?: string }) => [i.src, i.purpose ?? "any"])).toEqual([
    ["/icon-192.png", "any"], ["/icon-512.png", "any"], ["/icon-maskable-512.png", "maskable"],
  ]);
  for (const i of m.icons) expect(pngSize(i.src.slice(1)).join("x")).toBe(i.sizes);
  expect(pngSize("apple-touch-icon.png")).toEqual([180, 180]);
  expect(pngSize("favicon-32.png")).toEqual([32, 32]);
});

it("index.html links the manifest and the icons", () => {
  const html = readFileSync("src/web/index.html", "utf8");
  for (const href of ["/manifest.webmanifest", "/apple-touch-icon.png", "/favicon.svg", "/favicon-32.png"])
    expect(html).toContain(`href="${href}"`);
  expect(html).toContain('name="theme-color" content="#F7F2E7"');
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run tests/web/brand.test.ts`
Expected: FAIL, files missing.

- [ ] **Step 3: Create the SVGs**

`favicon.svg` is a copy of `logo.svg`. `app-icon.svg` is:

```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <pattern id="air" width="104" height="104" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <rect width="104" height="104" fill="#F7F2E7"/>
      <rect width="36" height="104" fill="#C8423B"/>
      <rect x="52" width="36" height="104" fill="#3C5A99"/>
    </pattern>
  </defs>
  <rect width="512" height="512" fill="url(#air)"/>
  <rect x="40" y="40" width="432" height="432" rx="80" fill="#F7F2E7"/>
  <svg x="64" y="64" width="384" height="384" viewBox="0 0 64 64"><!-- logo group --></svg>
</svg>
```

Replace the comment with the logo group. The logo already fits the 80 % safe circle, so one master serves the maskable icon too.

- [ ] **Step 4: Render the PNGs on the Mac** (tried on 2026-12-18 with the installed Chrome)

```bash
cd src/web/public && T=$(mktemp -d)
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
shot() { "$CHROME" --headless --disable-gpu --hide-scrollbars --user-data-dir="$T/profile" \
  --default-background-color=00000000 --window-size=1024,1024 --screenshot="$T/$2.png" "file://$PWD/$1"; }
shot brand/app-icon.svg icon; shot favicon.svg favicon
size() { sips -z "$2" "$2" "$T/$1.png" --out "$3"; }
size icon 180 apple-touch-icon.png; size icon 192 icon-192.png; size icon 512 icon-512.png
size icon 512 icon-maskable-512.png; size favicon 32 favicon-32.png
```

Open the results: the icon has the stripe on all four sides, and the favicon background is transparent. Put the command in `docs/brand.md` under "Icon files".

- [ ] **Step 5: Write the manifest and the links**

Manifest values are in the test. In `index.html` add `<link rel="manifest">`, `<link rel="apple-touch-icon">`, `<link rel="icon" type="image/svg+xml">`, `<link rel="icon" type="image/png" sizes="32x32">`, and set `theme-color` to `#F7F2E7`.

- [ ] **Step 6: Verify and commit**

Run the four checks, then `ls dist/web`. Expected: all clean, and the icons and manifest are listed. If Vite renames a linked file, the manifest must still resolve at `/manifest.webmanifest`.
Commit: `chore(web): add the app icon, manifest and favicon (Closes #77)`

---

### Task 3: The home as a collection of postcards (#78)

**Files:**
- Create: `src/web/lib/postcard.ts`, `src/web/components/Postcard.svelte`, `tests/web/postcard.test.ts`
- Modify: `src/web/views/TripList.svelte`
- Delete: `src/web/components/TripCard.svelte`

**Interfaces:**
- Consumes: `BrandMark`, `--brand-*`, `--airmail` from Task 1; existing `featuredTrip`, `tripSections`, `themed`, `formatDateRange`, `toHash`.
- Produces: `tiltFor(id: string): number`, from -1 to 1; `Postcard` with props `{ trip: TripSummary; kind: "idea" | "planned" | "ongoing" | "done"; large?: boolean; badge?: string }`.

- [ ] **Step 1: Write the failing test**

```ts
// tests/web/postcard.test.ts
import { describe, expect, it } from "vitest";
import { tiltFor } from "../../src/web/lib/postcard.js";

describe("tiltFor", () => {
  const ids = Array.from({ length: 20 }, (_, i) => `trip-${i}`);
  it("is stable and within -1..1", () => {
    for (const id of [...ids, "", "città-è"]) {
      expect(tiltFor(id)).toBe(tiltFor(id));
      expect(Math.abs(tiltFor(id))).toBeLessThanOrEqual(1);
    }
  });
  it("spreads similar ids over both directions", () => {
    const t = ids.map(tiltFor);
    expect(new Set(t).size).toBeGreaterThan(10);
    expect(Math.min(...t)).toBeLessThan(-0.3);
    expect(Math.max(...t)).toBeGreaterThan(0.3);
  });
});
```

- [ ] **Step 2: Run it**

Run: `npx vitest run tests/web/postcard.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `tiltFor`** with a 32-bit FNV-1a hash of the id, scaled to -1..1. If similar ids do not spread, add a final avalanche step; do not loosen the test.

- [ ] **Step 4: Build `Postcard.svelte`**

- One `<a use:themed={trip.theme}>`. The link keeps today's rule: section `today` only when `large` and `kind === "ongoing"`, otherwise `info`.
- Content in order: badge (if given), `theme?.eyebrow` (only when `large` and set), dates, title, destination. No "Apri il viaggio".
- Front: today's featured gradient (`--c-primary-deep` based, so light text stays readable on pale themes), motif watermark, title in `--font-display`, dates in `--font-mono`, `--stripe` as a 4 px band at the bottom edge. Radius 3 px. Shadow from the mockup.
- Shape: `min-height` from a 3:2 ratio, never a fixed height, so long text makes it grow. Keep the top-right corner free for the stamp: 64 px wide, 96 px when `large`.
- Tilt: inline `--tilt` from `tiltFor(trip.id)`; `transform: rotate(calc(var(--tilt) * var(--tilt-max)))`, with `--tilt-max` 1deg, and 2.5deg from 768 px. Hover and `:focus-visible` straighten and lift by 2 px, with a 0.18 s transition removed under `prefers-reduced-motion: reduce`. Keep a visible focus outline.
- `kind="idea"`: `--brand-paper` background, dashed border, `--brand-ink` text, no gradient, stripe or shadow, and "Date da decidere" in place of the dates.
- `kind="done"`: `filter: saturate(0.85)` and no opacity change.
- `kind="ongoing"` with a badge: keep today's pulsing dot, also stopped by reduced motion.

- [ ] **Step 5: Rebuild `TripList.svelte`**

- Header: `--airmail` stripe, 6 px, below `--safe-top`. Then the lockup: `<BrandMark size={44} />`, `<h1>Cartoline</h1>` (Fraunces italic 500, `--brand-ink`), and the kicker "Antonio & Francesca" in uppercase mono, `--brand-blue`.
- Featured trip: `<Postcard large badge={featured.label} kind={featured.kind === "ongoing" ? "ongoing" : "planned"} />`, at most 560 px wide. Sections: `<Postcard kind={sec.status} />` in today's 1/2/3 column grid, with gaps wide enough that tilted cards do not touch.
- Empty state: a dashed blank postcard holding `BrandMark` replaces the compass; its text is unchanged.
- Skeletons: 3:2, radius 3 px, paper tones. The error state keeps its text and "Riprova".
- Delete `TripCard.svelte` and the styles nothing uses any more.

- [ ] **Step 6: Check it in the browser**

Run `npm run dev:server` and `npm run dev:web` on a development database with `npm run import:dublino` and `npm run demo:lisbona`. Check 390, 768, 1024 and 1440 px. Give one trip a title of about 60 characters and another the status `idea`. Expected: no horizontal scroll, no cut text, keyboard focus visible, and reduced motion respected. Screenshots go in the PR.

- [ ] **Step 7: Verify and commit**

Run the four checks; expected: all clean.
Commit: `feat(web): show the home as a collection of postcards (Closes #78)`

---

### Task 4: City stamp and postmark (#79)

**Files:**
- Create: `src/web/components/Stamp.svelte`, `src/web/components/Postmark.svelte`
- Modify: `src/web/lib/postcard.ts`, `src/web/lib/theme.ts`, `src/web/styles/base.css`, `src/web/components/Postcard.svelte`, `tests/web/postcard.test.ts`, `tests/web/theme.test.ts`

**Interfaces:**
- Consumes: `Postcard` from Task 3; `contrastRatio`, `onColor`, `applyTheme`, `clearTheme`.
- Produces: `postmarkLabel(trip: { destination: string; title: string; endDate: string }): { place: string; date: string }`; CSS variable `--c-stamp-ink`, set by `applyTheme`; `Stamp` with props `{ motif: string | null | undefined; large?: boolean; empty?: boolean }`; `Postmark` with props `{ place: string; date: string }`.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/web/postcard.test.ts
describe("postmarkLabel", () => {
  const t = { destination: "Dublino, Irlanda", title: "Dublino '26", endDate: "2026-12-12" };
  it("uses the place before the comma and the last day", () => {
    expect(postmarkLabel(t)).toEqual({ place: "DUBLINO", date: "12·12·26" });
  });
  it("falls back to the title without a destination", () => {
    expect(postmarkLabel({ ...t, destination: " " }).place).toBe("DUBLINO '26");
    expect(postmarkLabel({ ...t, destination: ", Irlanda" }).place).toBe("DUBLINO '26");
  });
  it("cuts a long name to 12 characters", () => {
    expect(postmarkLabel({ ...t, destination: "San Francisco de Quito" }).place).toBe("SAN FRANCIS…");
  });
});
```

```ts
// tests/web/theme.test.ts
it.each([
  ["#1d4e89", "#E8B931", "#E8B931"], // readable accent is kept
  ["#1d4e89", "#1f5c9a", "#ffffff"], // accent too close to the primary
  ["#f3e9c8", "#f0dc9a", "#1a241f"], // pale primary: dark ink
])("stamp ink on %s with accent %s is %s", (primary, accent, ink) => {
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
```

- [ ] **Step 2: Run them**

Run: `npx vitest run tests/web/postcard.test.ts tests/web/theme.test.ts`
Expected: FAIL, `postmarkLabel` missing and `--c-stamp-ink` empty. The broken-theme test may already pass: it protects existing behaviour.

- [ ] **Step 3: Implement the helpers**

`--c-stamp-ink` is the accent when its contrast on the primary is at least 3:1 (the WCAG level for graphics), otherwise `onColor(primary)`. The spec says white; on a pale primary white would vanish, so ink is used there. Add it to `VARS`, with the default `#fff` in `base.css`. Upper-case with `toLocaleUpperCase("it")`; a cut name is 11 characters plus `…`.

- [ ] **Step 4: Build `Stamp.svelte`**

White perforated paper around a `--c-primary` panel with the `MotifIcon` in `--c-stamp-ink`. Perforation is a CSS radial-gradient mask, with no SVG ids, because the component repeats on the page. Panel 28×33 px, 44×52 px when `large`. `empty`: transparent, dashed outline, muted motif. `aria-hidden="true"`.

- [ ] **Step 5: Build `Postmark.svelte`**

One SVG: two rings (radii 24 and 18) and three waves in a 90×60 view box, as in the mockup, drawn in `--brand-paper`, with place and date inside the inner ring in IBM Plex Mono. Names over 7 characters use `textLength="32"` with `lengthAdjust="spacingAndGlyphs"`. `aria-hidden="true"`, `pointer-events: none`.

- [ ] **Step 6: Place them in `Postcard.svelte`**

The stamp sits top right on every postcard, `empty` for ideas. `kind="done"` adds the postmark with the ring on the card to the left of the stamp and the waves crossing the stamp, so the text is never on the white border.

- [ ] **Step 7: Check it in the browser**

Same setup as Task 3, with Dublino in the past. Check 390 and 1440 px, at 2x too. Expected: "DUBLINO" and "12·12·26" readable, the long title clear of stamp and postmark, the idea stamp empty. Screenshots go in the PR.

- [ ] **Step 8: Verify and commit**

Run the four checks; expected: all clean.
Commit: `feat(web): add city stamps and the postmark of past trips (Closes #79)`

---

### Task 5: Branded login and error pages (#80)

**Files:**
- Create: `tests/server/oauth/login-page.test.ts`
- Modify: `src/server/oauth/login-page.ts`, `tests/web/brand.test.ts`

**Interfaces:**
- Consumes: the logo group and `logoGroup` from Task 1. `renderLoginPage`, `renderErrorPage` and `pageHeaders` keep their signatures.

- [ ] **Step 1: Write the tests**

Add `src/server/oauth/login-page.ts` to the `it.each` list in `brand.test.ts`, then:

```ts
// tests/server/oauth/login-page.test.ts
import { describe, expect, it } from "vitest";
import { pageHeaders, renderErrorPage, renderLoginPage } from "../../../src/server/oauth/login-page.js";

const login = renderLoginPage({ requestId: 'r"1', redirectHost: "claude.ai", error: "<b>no</b>" });

describe("OAuth pages", () => {
  it.each([["login", login], ["error", renderErrorPage("<b>no</b>")]])("%s page carries the brand, inline only", (_, html) => {
    expect(html).toContain("<svg");
    expect(html).toContain("#F7F2E7");
    expect(html).not.toMatch(/<(script|img|link)\b|url\(|@import|style="/);
    expect(html).toContain("&lt;b&gt;no&lt;/b&gt;");
  });
  it("keeps the form as it was", () => {
    expect(login).toContain('<form method="post" action="/oauth/authorize"><input type="hidden" name="request_id" value="r&quot;1">');
    expect(login).toContain('autocomplete="username"');
    expect(login).toContain('autocomplete="current-password"');
    expect(login).toContain("Continua solo se hai appena aggiunto Cartoline in Claude da questo dispositivo.");
  });
  it("keeps the CSP", () => {
    expect(pageHeaders(["https://claude.ai/cb"])["Content-Security-Policy"]).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://claude.ai; frame-ancestors 'none'",
    );
  });
});
```

- [ ] **Step 2: Run them**

Run: `npx vitest run tests/server/oauth/login-page.test.ts tests/web/brand.test.ts`
Expected: the brand tests FAIL. The form and CSP tests PASS already: they pin what must not change.

- [ ] **Step 3: Restyle `STYLE` and `shell`**

Only these two change. Paper background, night-blue text, the Task 1 airmail gradient as a 6 px bar at the top, the logo (56 px, `aria-hidden`) above the title, `h1` in `italic 500 1.9rem Georgia, serif`, button `#1F3642` on white text, `.err` in `#B5452F`, and a visible `:focus-visible` outline. The logo is a constant string in this file, with no user data in it.

- [ ] **Step 4: Verify, review and commit**

Run the four checks; expected: all clean, `tests/server/oauth/flow.test.ts` included. Run the `security-reviewer` agent on the diff and fix its findings before the PR.
Commit: `feat(server): brand the login and error pages (Closes #80)`

---

### Task 6: The logo on the way home (#81)

**Files:**
- Modify: `src/web/components/Sidebar.svelte`, `src/web/components/NavSheet.svelte`

**Interfaces:**
- Consumes: `BrandMark` from Task 1.

- [ ] **Step 1: Swap the icons**

In the two existing "Tutti i viaggi" buttons, `<BrandMark size={24} />` replaces `<Icon name="left" size={16} />` (Sidebar) and `<Icon name="home" />` (NavSheet). Text, handlers and 44 px height are unchanged, and no control is added. If an icon name is no longer used anywhere, remove it from `src/web/lib/icons.ts`.

- [ ] **Step 2: Check it in the browser**

At 1440 px (sidebar) and 390 px ("Altro" sheet), on Dublino and Lisbona. Expected: the logo keeps its own colours, labels stay aligned with the other entries, and exactly one "Tutti i viaggi" shows per layout. Screenshots go in the PR.

- [ ] **Step 3: Verify and commit**

Run the four checks; expected: all clean.
Commit: `feat(web): use the logo on the way back to the home (Closes #81)`

---

## Closing the milestone

After the last merge and a deploy run by Antonio: install the app on the iPhone home screen and check the icon, the status bar and the login page on the real phone.
