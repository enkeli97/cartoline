# Cartoline — Plan 6: frontend redesign (desktop and phone) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The web app has its own desktop layout (sidebar, content, sticky map) and its own phone layout (top bar, bottom tab bar, sheets), one entry point per function, in the same per-trip editorial look.

**Architecture:** Pure navigation and state rules move into small tested modules in `src/web/lib`. `TripShell` becomes a layout shell that picks desktop or phone navigation with `MediaQuery` from `svelte/reactivity` and CSS breakpoints. Components own their styles in `<style>` blocks; `src/web/styles/` keeps only tokens, reset/typography and the app-shell grid. No server, API, schema or MCP change.

**Tech Stack:** Svelte 5.61 (runes, `svelte/reactivity` `MediaQuery`), Vite, TypeScript strict, Leaflet + OSM tiles, svelte-dnd-action, Vitest (+ jsdom for DOM helpers), svelte-check.

**Spec:** `docs/superpowers/specs/2026-12-16-frontend-redesign-design.md` and its approved mockup `docs/superpowers/specs/2026-12-16-frontend-redesign-mockup.html` (open it in a browser: it is the visual reference for every task). `.claude/rules/web-ui.md` stays binding.

**Branch:** one branch per issue, from `main`, each merged before the next starts (tasks touch the same shell).

## Global Constraints

- All user-visible text Italian; code, identifiers, comments English.
- Breakpoints: phone `< 768px`, tablet `768–1023px` (side-by-side day map only at `min-width: 900px`), desktop `min-width: 1024px`. Written as plain media queries; in script use `new MediaQuery("min-width: 1024px")`.
- Labels, one per destination, everywhere: `Cibo`, `Arte`, `Storia`, `Consigli`, `Info & prenotazioni`, `Diario`, `Modifiche`, `Tutti i viaggi`, `Riordina`, `Fine riordino`, `Percorso in Google Maps`, `Dove sono`, `Centra`, `Chiudi la mappa`, `Apri il viaggio`. History page heading `Modifiche al piano`. Phone tabs `Oggi`, `Giorni`, `Guida`, `Altro`.
- Hash routes unchanged (`#/`, `#/trip/<id>/<section>`, sections `day:<dayId>`, `food`, `art`, `history`, `tips`, `info`, `diary`, `history-log`). One additive section, `today` (Task 1), resolved at load and replaced in the URL.
- Theme only through CSS variables set by `applyTheme`; no hard-coded trip colours in components.
- Rich text only through `{@html renderRichText(...)}`; data links only through `safeHttpUrl`; destructive actions only through `ConfirmDialog`; errors shown in Italian and logged with `console.error`, no empty `catch`.
- Leaflet map created only when its container has a size; `invalidateSize` + refit on resize and on expand/collapse; `map.remove()` on unmount.
- Phone: tap targets ≥ 44 px, safe-area insets (`env(safe-area-inset-*)`) on top bar, tab bar, sheets; the collapsed map never captures scroll.
- No new runtime dependency. Dev dependencies unchanged.
- Every commit: `npm run typecheck`, `npm run check:web`, `npm test`, `npm run build` green.
- Behaviour that must not change: checks (queue, optimistic tick, reload on failure), notes, stop edit/move/delete with confirmation, reorder saving, history restore wording "Annullata la modifica #N", guide filters resetting to «Tutti», map notices (tiles, geolocation, offline), rich text, theme per trip, focus return to the opener.

## Review Focus

1. A trip with many days (10–14): the sidebar day list scrolls inside the sidebar and the Giorni sheet scrolls; nothing pushes "Tutti i viaggi" off screen. (Task 2 visual check with a 14-day fixture.)
2. Resizing across 1024 px with a stop open: the detail switches between panel and sheet without losing the open stop or unsaved edit fields, and the map refits. (Task 4 step.)
3. Today outside the trip days while the trip is marked `ongoing` (status set by hand): no "Oggi" tab, `today` route lands on Info. (Task 1 test.)
4. Closing the stop detail with unsaved edits by ✕, backdrop, Esc or a marker click asks first; with no changes it closes at once. (Task 4 test on `editDirty`.)
5. Deep link to a day that no longer exists: the not-found state offers the days (Giorni), not Info, and no "Riprova"; a network error on load does offer "Riprova". (Task 6 test on `loadErrorKind`.)

---

## File structure

| File | Responsibility |
|---|---|
| `src/web/lib/navigation.ts` (new) | Section lists and labels, day entries, `todayDayId`, `phoneTabs`, `sectionTitle`, `landingSection` |
| `src/web/lib/editing.ts` | + `editDirty`, `deleteMessage` wording |
| `src/web/lib/home.ts` | section order In corso / Prossimi / Idee / Passati |
| `src/web/lib/guide.ts` | + `showFilters` |
| `src/web/lib/router.ts` | + `today` section |
| `src/web/styles/tokens.css` (new) | spacing, type scale, radii, shadows, z-index, breakpoint notes |
| `src/web/styles/layout.css` (new) | app shells: desktop grid, phone top bar/tab bar, safe areas |
| `src/web/styles/base.css` | reduced to reset, typography, theme-variable defaults, focus ring, utilities |
| `src/web/views/TripShell.svelte` | data owner + layout shell (desktop / phone) |
| `src/web/components/Sidebar.svelte` (new) | desktop navigation |
| `src/web/components/TopBar.svelte`, `TabBar.svelte`, `NavSheet.svelte` (new) | phone navigation |
| `src/web/components/TripHeader.svelte` (replaces `Hero.svelte`) | compact hero |
| `src/web/views/DayView.svelte`, `components/DayMap.svelte`, `components/MapTools.svelte` (new) | day layout, map modes |
| `src/web/views/StopDetail.svelte` (replaces `StopSheet.svelte`) | one component, panel or sheet |
| `src/web/components/ReorderList.svelte` (new) | reorder mode |
| Deleted | `Navbar.svelte`, `ChipBar.svelte`, `Hero.svelte`, `StopSheet.svelte` |

---

### Task 1: Navigation model and small rule changes

**Files:**
- Create: `src/web/lib/navigation.ts`, `tests/web/navigation.test.ts`
- Modify: `src/web/lib/router.ts`, `src/web/lib/home.ts`, `src/web/lib/guide.ts`, `src/web/lib/editing.ts` and their tests in `tests/web/`

**Interfaces:**
- Produces:
  - `type NavItem = { id: string; label: string }`
  - `GUIDE_SECTIONS: NavItem[]` = food Cibo, art Arte, history Storia, tips Consigli
  - `TRIP_SECTIONS: NavItem[]` = info `Info & prenotazioni`, diary Diario, history-log Modifiche
  - `type DayEntry = { id: string /* "day:<dayId>" */; short: string /* formatDayChip */; title: string }`
  - `dayEntries(days: Pick<Day,"id"|"date"|"title">[]): DayEntry[]`
  - `todayDayId(days: Pick<Day,"id"|"date">[], today: string): string | null`
  - `type PhoneTab = "oggi" | "giorni" | "guida" | "altro"`
  - `phoneTabs(days, today): PhoneTab[]` — `oggi` first only when `todayDayId` is not null
  - `sectionTitle(section: string, days): string` — the top-bar name (`day:x` → day title, others → their label; unknown → `""`)
  - `landingSection(days, today): string` — `day:<todayDayId>` or `"info"`
  - router: `"today"` is a valid section
  - `showFilters(cats: string[]): boolean` — `cats.length > 2` (cats includes «Tutti»)
  - `editDirty(stop: Pick<Stop,"title"|"startTime"|"endTime"|"timeLabel">, dayId: string, f: { title: string; start: string; end: string; label: string; day: string }): boolean` — same normalisation as `save()` in `StopSheet.svelte` (trim title/label, empty → null)
  - `deleteMessage(title)` → `Eliminare «${title}»? Potrai ripristinarla da Modifiche.`
  - `tripSections` order: In corso, Prossimi, Idee, Passati

- [ ] **Step 1: Write the failing tests**

```ts
// tests/web/navigation.test.ts
const days = [
  { id: "d1", date: "2026-12-10", title: "Ovest & Docklands" },
  { id: "d2", date: "2026-12-11", title: "Medioevo" },
];
it("todayDayId finds the day with today's date", () => {
  expect(todayDayId(days, "2026-12-11")).toBe("d2");
  expect(todayDayId(days, "2026-12-12")).toBeNull();
});
it("phoneTabs has Oggi only on a trip day", () => {
  expect(phoneTabs(days, "2026-12-10")).toEqual(["oggi", "giorni", "guida", "altro"]);
  expect(phoneTabs(days, "2027-01-01")).toEqual(["giorni", "guida", "altro"]);
});
it("landingSection goes to today's day, else Info", () => {
  expect(landingSection(days, "2026-12-10")).toBe("day:d1");
  expect(landingSection(days, "2026-11-01")).toBe("info");
});
it("labels are the unified ones", () => {
  expect(GUIDE_SECTIONS.map((s) => s.label)).toEqual(["Cibo", "Arte", "Storia", "Consigli"]);
  expect(TRIP_SECTIONS.map((s) => s.label)).toEqual(["Info & prenotazioni", "Diario", "Modifiche"]);
});
it("sectionTitle names days and sections", () => {
  expect(sectionTitle("day:d2", days)).toBe("Medioevo");
  expect(sectionTitle("history-log", days)).toBe("Modifiche");
  expect(sectionTitle("day:gone", days)).toBe("");
});
```

Also: `router.test.ts` — `parseHash("#/trip/x/today")` → `{ name: "trip", tripId: "x", section: "today" }`; `guide.test.ts` — `showFilters(["Tutti"])` false, `showFilters(["Tutti","Pub"])` false, `showFilters(["Tutti","Pub","Dolci"])` true; `editing.test.ts` — `editDirty` false for an untouched form (`"  Title "` vs `"Title"`, `""` vs `null`), true for a changed time or a different day, and the new `deleteMessage` text; `home.test.ts` — section titles in the new order.

- [ ] **Step 2: Run `npx vitest run tests/web` — expect the new tests to FAIL**
- [ ] **Step 3: Implement the functions above** (`todayDayId` compares `day.date === today`; `today` comes from `localISODate()` in `lib/home.ts`, never computed here)
- [ ] **Step 4: Run `npx vitest run tests/web` — PASS; then the four global checks**
- [ ] **Step 5: Commit** `feat(web): navigation model and unified labels (Refs #<issue>)`

---

### Task 2: Style foundation and the trip shell (navigation)

**Files:**
- Create: `src/web/styles/tokens.css`, `src/web/styles/layout.css`, `src/web/components/Sidebar.svelte`, `TopBar.svelte`, `TabBar.svelte`, `NavSheet.svelte`, `TripHeader.svelte`
- Modify: `src/web/main.ts` (import order tokens → base → layout), `src/web/views/TripShell.svelte`, `src/web/styles/base.css`
- Delete: `src/web/components/Navbar.svelte`, `ChipBar.svelte`, `Hero.svelte` and their CSS in `base.css`

**Interfaces:**
- Consumes: Task 1 `GUIDE_SECTIONS`, `TRIP_SECTIONS`, `dayEntries`, `phoneTabs`, `sectionTitle`, `landingSection`; `progress()` from `lib/format.ts`; `localISODate()` from `lib/home.ts`.
- Produces:
  - `Sidebar` props `{ trip: TripDoc; section: string; done: number; total: number; onselect: (id: string) => void; onhome: () => void }`
  - `TopBar` props `{ title: string; current: string; done: number; total: number }` (plain text, no buttons)
  - `TabBar` props `{ tabs: PhoneTab[]; active: PhoneTab | null; onpick: (t: PhoneTab) => void }`
  - `NavSheet` props `{ kind: "giorni" | "guida" | "altro"; days: DayEntry[]; section: string; onselect: (id: string) => void; onhome: () => void; onclose: () => void }` — dialog with `dialogFocus`, ✕, backdrop, Esc
  - `TripHeader` props `{ trip: TripDoc; diary: boolean }` — stripe, title, dates, motif watermark; no progress
  - `TripShell` exposes a content slot area `<main class="trip-content">` and, on the day view, a right column `<aside class="trip-aside">` (used by Task 3)

- [ ] **Step 1: Write `tokens.css` and `layout.css`** — desktop: `grid-template-columns: 264px minmax(0,1fr)`, sidebar `position: sticky; top: 0; height: 100dvh; overflow-y: auto`; day view adds a third column `minmax(360px, 42%)` through a `.has-aside` class on the shell. Phone: top bar sticky with `padding-top: env(safe-area-inset-top)`, tab bar fixed bottom with `padding-bottom: env(safe-area-inset-bottom)`, content `padding-bottom: calc(64px + env(safe-area-inset-bottom))`. Tablet uses the phone shell with a wider content column.
- [ ] **Step 2: Build the four navigation components and `TripHeader`**, matching mockup screens 2, 5 and 6 (sidebar groups Giorni / Guida / Viaggio, "Tutti i viaggi" at the bottom, progress under the title; sheets list days with `short · title`).
- [ ] **Step 3: Rewrite `TripShell`'s template** — `const desktop = new MediaQuery("min-width: 1024px")`; desktop renders `Sidebar`, phone/tablet render `TopBar` + `TabBar` + the open `NavSheet`. Tab "oggi" navigates to `landingSection(...)`; "giorni"/"guida"/"altro" open their sheet; picking an item closes the sheet and navigates. When `section === "today"`, replace the hash with `landingSection(trip.days, localISODate())` using `location.replace` once the trip is loaded. Data logic (load, refresh, checks queue, toast, lightbox, jump) stays as it is.
- [ ] **Step 4: Remove `Navbar`, `ChipBar`, `Hero` and their CSS; move remaining shell CSS from `base.css` to `layout.css`.**
- [ ] **Step 5: Checks** — four global checks green; then in the browser (`npm run dev:web` + `npm run dev:server` with a seeded DB) at 390, 768, 1024, 1440 px: every section reachable once per layout, sheets close on ✕/backdrop/Esc and return focus, a 14-day trip scrolls inside the sidebar and the Giorni sheet (Review Focus 1). Screenshots in the PR.
- [ ] **Step 6: Commit** `feat(web): sidebar and phone tab bar replace the three navigations (Refs #<issue>)`

---

### Task 3: Day view layout and the map

**Files:**
- Create: `src/web/components/MapTools.svelte`
- Modify: `src/web/views/DayView.svelte`, `src/web/components/DayMap.svelte`, `src/web/components/StopCard.svelte`, `src/web/lib/format.ts` (only if a helper is needed)

**Interfaces:**
- Consumes: Task 2 shell (`.has-aside` + `<aside class="trip-aside">`).
- Produces:
  - `DayMap` props `{ day; homeBase; checks; mode: "panel" | "compact" | "full"; highlight: string | null; onmarker: (stopId: string) => void; onexpand?: () => void; oncollapse?: () => void }`
  - `DayView` keeps its props; adds internal `hoverId` and `mapMode`.

- [ ] **Step 1: Desktop (≥ 1024 px)** — the map renders in the aside, sticky, full viewport height, `mode="panel"`, pans and zooms. Hover/focus on a stop card sets `highlight` (marker gets a `.hl` class); marker click scrolls the card into view and pulses it (does not open the detail). A day with no geolocated stops shows the map column with the notice "Nessuna tappa sulla mappa per questo giorno".
- [ ] **Step 2: Phone and tablet portrait** — compact map on top, `mode="compact"`: `dragging`, `touchZoom`, `doubleClickZoom`, `boxZoom`, `keyboard` disabled, no tap-to-activate; tools row bottom-right: "Dove sono", expand. `mode="full"`: fixed, inset 0, above top bar and tab bar, interactions on, tools "Centra", "Dove sono", "Chiudi la mappa". `invalidateSize` + refit after every mode change. Marker tap opens the detail (phone). Tablet landscape (≥ 900 px): two-column grid, map not sticky, `mode="panel"`.
- [ ] **Step 3: Day header** — kicker, title, intro, then a row with "Riordina" (when ≥ 2 stops) and "Percorso in Google Maps" (when `safeHttpUrl(day.gmapsUrl)`). Remove the "Mappa del giorno" row and the old `.btn-gmaps` paragraph.
- [ ] **Step 4: StopCard** — `stopPropagation` on the title button so `onopen` fires once; image zoom removed from cards (the lightbox stays for the detail); done title struck through and muted.
- [ ] **Step 5: Checks** — four global checks; browser at 390/768/900/1024/1440: notices (tiles, geolocation, offline) still show and the geolocation ✕ is ≥ 44 px; collapsed map does not scroll-trap; expand/collapse refits. Screenshots.
- [ ] **Step 6: Commit** `feat(web): day view with sticky desktop map and compact phone map (Refs #<issue>)`

---

### Task 4: Stop detail (panel and sheet)

**Files:**
- Create: `src/web/views/StopDetail.svelte`
- Modify: `src/web/views/DayView.svelte`, `src/web/lib/focus.ts` (only if the panel needs a non-trapping variant)
- Delete: `src/web/views/StopSheet.svelte`
- Test: `tests/web/editing.test.ts` (`editDirty`, from Task 1)

**Interfaces:**
- Consumes: Task 1 `editDirty`, `deleteMessage`; Task 3 aside and `DayView` state.
- Produces: `StopDetail` props as `StopSheet` today plus `presentation: "panel" | "sheet"`.

- [ ] **Step 1: One component, two presentations** — `"sheet"` (phone/tablet): today's bottom sheet, modal, `dialogFocus` trap, backdrop, ✕, Esc, prev/next as two icon buttons (`aria-label` "Tappa precedente" / "Tappa successiva") with `n/m`. `"panel"` (desktop): rendered inside the aside over the map, `role="region"` with `aria-labelledby`, no backdrop, no focus trap, ✕ and Esc close and return focus to the card; no prev/next.
- [ ] **Step 2: Places stacked** — every place shown one after another, each with `id="place-<placeId>"`; when there is more than one, a row of chip buttons at the top scrolls to each (`scrollIntoView` inside the body). Remove tabs, `sub`, "Vedi tutti" and the tab key handler.
- [ ] **Step 3: Edit mode** — "Modifica" opens the form; "Elimina tappa" lives at the bottom of the form as a danger button and still opens `ConfirmDialog`. While editing: prev/next and the note form are hidden. Separate state `editError`, `deleteError`, `noteError`, each shown next to its form.
- [ ] **Step 4: Unsaved changes** — closing (✕, backdrop, Esc, another card or marker, prev/next) while `editDirty(...)` is true opens `ConfirmDialog` "Uscire senza salvare le modifiche?" with confirm "Esci senza salvare"; clean form closes at once (Review Focus 4).
- [ ] **Step 5: Breakpoint switch** — `presentation` derives from the same `MediaQuery`; the open stop index and the edit fields live in `DayView`/`StopDetail` state that survives the switch (Review Focus 2: resize from 1440 to 390 with the form dirty keeps the values).
- [ ] **Step 6: Checks** — four global checks; browser: open, edit, cancel, save, move to another day ("Sposta in"), delete with confirm, add a note, on desktop and phone. Screenshots.
- [ ] **Step 7: Commit** `feat(web): one stop detail as desktop panel or phone sheet (Refs #<issue>)`

---

### Task 5: Reorder

**Files:**
- Create: `src/web/components/ReorderList.svelte`
- Modify: `src/web/views/DayView.svelte`, `src/web/components/DayMap.svelte`

**Interfaces:**
- Produces: `ReorderList` props `{ items: { id: string; title: string }[]; onconsider; onfinalize }` (same events as today's `dndzone` usage).

- [ ] **Step 1: Move the reorder list into `ReorderList`** with a 44 px handle per row; `touch-action: none` only on the handle (svelte-dnd-action `dragHandle` pattern); rows keep the number and title.
- [ ] **Step 2: Toggle** — header button "Riordina" ⇄ "Fine riordino" (`aria-pressed`). While reordering: marker clicks and card clicks do not open the detail; on the phone the compact map is hidden; on desktop the map follows the in-progress order (as today).
- [ ] **Step 3: Checks** — four global checks; browser: drag by handle on 390 px (touch emulation) without the page scrolling, keyboard reorder still works, save failure restores the order and shows the toast.
- [ ] **Step 4: Commit** `feat(web): reorder with a drag handle and Fine riordino (Refs #<issue>)`

---

### Task 6: Home, guide, info, diary, history, error states

**Files:**
- Modify: `src/web/views/TripList.svelte`, `src/web/components/TripCard.svelte`, `src/web/views/GuideFood.svelte`, `GuideArt.svelte`, `GuideHistory.svelte`, `GuideTips.svelte`, `InfoView.svelte`, `DiaryView.svelte`, `HistoryView.svelte`, `src/web/views/TripShell.svelte` (error states), `src/web/lib/api.ts` (only to export the status check)
- Test: `tests/web/api.test.ts`

**Interfaces:**
- Consumes: Task 1 `showFilters`, `TRIP_SECTIONS` labels; `ApiError.status`.
- Produces: `loadErrorKind(e: unknown): "missing" | "network"` in `src/web/lib/api.ts` (`ApiError` with status 404 → `"missing"`, everything else `"network"`).

- [ ] **Step 1: Write the failing test** — `loadErrorKind(new ApiError(404, "x"))` → `"missing"`; `new ApiError(0, "Il server non risponde, riprova")` → `"network"`; `new Error("x")` → `"network"`.
- [ ] **Step 2: Implement it; run the test — PASS.**
- [ ] **Step 3: Home** — featured trip + grid (1 / 2 / 3 columns at < 768 / 768–1023 / ≥ 1024), groups in the Task 1 order, CTA "Apri il viaggio"; featured `ongoing` card links to section `today`, all others to `info`.
- [ ] **Step 4: Guide pages** — grid 1 / 2 / 3–4 columns; filter row only when `showFilters(cats)`, wraps on desktop, scrolls sideways on phone, one chip class; `GuideTips` heading "Consigli"; Storia jump tags unchanged.
- [ ] **Step 5: Info, Diary, History** — readable max width; history heading "Modifiche al piano", "Ripristina" unchanged, load error shows "Riprova".
- [ ] **Step 6: Error states in `TripShell`** — `"missing"`: "Viaggio non trovato" with only "← Tutti i viaggi"; `"network"`: message + "Riprova" + "← Tutti i viaggi". Unknown section: "Sezione non trovata" with a button "Vai ai giorni" that opens the first day (desktop) or the Giorni sheet (phone) (Review Focus 5).
- [ ] **Step 7: Checks** — four global checks; browser screens of the mockup 1, 5, 6, 7, 10 at 390 and 1440. Screenshots.
- [ ] **Step 8: Commit** `feat(web): home grid, guide grids and clearer error states (Refs #<issue>)`

---

### Task 7: Stylesheet cleanup and final visual pass

**Files:**
- Modify: `src/web/styles/base.css` and any component still relying on global classes
- Modify: `.claude/rules/web-ui.md` (layout rules: breakpoints, one entry point per function, map modes), `docs/known-issues.md` (trip-level notes cannot be added from the UI)

- [ ] **Step 1: Move every remaining component style into its component's `<style>` block**; `base.css` keeps reset, typography, theme-variable defaults, focus ring, `.visually-hidden`, buttons shared by several components (`.btn-primary`, `.btn-ghost`, `.btn-danger`), toast, skeleton. Delete dead selectors (`grep` every class in `base.css` against `src/web`; none may be unused).
- [ ] **Step 2: `prefers-reduced-motion` still disables animations** (sheets, pulse, map fly).
- [ ] **Step 3: Visual pass** at 390, 768, 1024, 1440 px for home, day, stop detail (read and edit), reorder, guide, info, diary, history, against the mockup; fix differences. Screenshots of all of them in the PR.
- [ ] **Step 4: Update `.claude/rules/web-ui.md` and `docs/known-issues.md`.**
- [ ] **Step 5: Commit** `refactor(web): component-scoped styles and layout rules (Refs #<issue>)`
