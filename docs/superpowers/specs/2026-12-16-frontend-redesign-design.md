# Cartoline — frontend redesign (desktop and phone)

Date: 2026-12-16. Owner: Antonio. Status: approved by Antonio (design and mockup), to be planned.

## Intent

Antonio and Francesca use Cartoline on the phone while travelling and on a computer while preparing a trip. Today the web app is the phone layout stretched: on a computer everything sits in a ~660 px column in the middle of the screen, navigation appears twice (top links and a row of pills), the map and the stops are stacked so you never see both, and the guide shows two cards per row in a small space. Almost all styling lives in one 1330-line file (`src/web/styles/base.css`) written for the phone, which is why widening it does not work.

The goal is a frontend that is structured properly and works and looks good on both a computer and a phone, each with its own layout rather than one stretched from the other.

## Goals

- A real desktop layout (≥ 1024 px): side navigation, content, and on the day view a map that stays visible next to the stops.
- A phone layout (< 768 px) built for one hand: navigation at the bottom, map that opens and closes, stops as cards.
- A tablet range (768–1023 px) that degrades sensibly (see Layout).
- Clean styling structure: shared tokens and layout rules, component styles next to their components.
- Every existing function keeps working the same way: checks, notes, reorder, edit and delete of stops, history and restore, diary, guide filters, map, "Dove sono".
- One entry point per function and per layout: no duplicate or useless buttons (Antonio: "togli i bottoni doppioni e inutili"). See Controls.

## Non-goals

- No change to the server, the API, the data or the MCP tools.
- No new features (no offline map — that is #27; no photos; no new sections).
- No change to the theme model: colours, fonts, stripe and motif still come from the trip theme through CSS variables (`applyTheme`).

## Anti-goals (a failure even if it works)

- Losing the editorial, per-trip look of the original Dublin guide (`legacy/dublino_26_antonio_francesca.html`) — Antonio asked for a place-specific theme per trip.
- A desktop that is just a wider phone, or a phone that is a squeezed desktop.
- Regressions on the phone: tap targets under 44 px, broken safe areas, the map trapping the page scroll.

## Constraints (from the project)

- Svelte 5 runes + Vite, Leaflet with OSM tiles, svelte-dnd-action; no new runtime dependency unless strictly needed and pure JS.
- `.claude/rules/web-ui.md` stays binding: Italian text, rich text only through `renderRichText`, `safeHttpUrl` for data links, `TripShell` owns the document and refreshes after writes, destructive actions through `ConfirmDialog`, errors shown in Italian and logged, Leaflet created only when its container has a size, `invalidateSize`/refit on resize, `map.remove()` on unmount.
- Hash routes stay as they are (`#/`, `#/trip/<id>/<section>`, sections `day:<dayId>`, `food`, `art`, `history`, `tips`, `info`, `diary`, `history-log`), so links and bookmarks keep working.

## Approaches considered

A. **Restructure the layout, keep the editorial look (chosen by Antonio).** New app shell per breakpoint, new navigation, day view with side map on desktop; components restyled inside the same visual language; CSS split by component.
B. Restyle only (CSS media queries on top of today's markup). Cheaper, but the duplicated navigation and the stacked map/list stay, and the 1330-line stylesheet gets worse.
C. New visual identity as well (new typography, new component look). More work and throws away the per-trip editorial style Antonio asked for.

## Design

### Layout by width

Desktop (≥ 1024 px), trip pages:

```
┌──────────────┬───────────────────────────────┬──────────────────┐
│ Dublino '26  │ Giovedì 10 · Ovest, Docklands  │                  │
│ 10–12 dic    │ intro del giorno               │   MAPPA fissa    │
│──────────────│ 1 Kilmainham Gaol  10:00 ☐     │   (segue la      │
│ GIORNI       │ 2 IMMA            11:45 ☐     │    tappa sotto   │
│ › Gio 10     │ 3 …                            │    il mouse)     │
│   Ven 11     │                                │                  │
│ GUIDA        │                                │                  │
│   Cibo, Arte │                                │                  │
│ Info, Diario │                                │                  │
└──────────────┴───────────────────────────────┴──────────────────┘
```

- Left sidebar (fixed width, full height, sticky): trip title, dates, progress, then groups **Giorni** (each day, with its title; a long list scrolls inside the sidebar), **Guida** (Cibo, Arte, Storia, Consigli), **Viaggio** (Info & prenotazioni, Diario, Modifiche), and a **Tutti i viaggi** link. Title and dates are plain text; the link is the only way home. Progress lives here only. This replaces the top links, the pill row and the drawer.
- Day view: stops in the centre column, the map in a right column that is sticky and fills the viewport height. Hovering or focusing a stop highlights its marker; clicking a marker scrolls to and highlights the stop (it does not open the detail). A day with no stops on the map shows the map column with a short notice.
- Stop detail on desktop: opens in the right column over the map (panel with ✕ and Esc, not modal, no focus trap), so the list stays visible; the map comes back on close. Edit mode lives in the same panel. One `StopDetail` component, presented as a panel on desktop and as a bottom sheet on the phone.
- Other sections (guide, info, diary, history): no map column; the content takes the centre and right space, with a comfortable maximum width for running text; guide cards in a grid of 3–4 columns depending on width.
- The trip hero (title, theme stripe, motif) becomes a compact header at the top of the content column on desktop.

Phone (< 768 px), trip pages:

- Top bar: trip title and the current section/day name, plus progress. Plain text, not a button.
- Bottom tab bar, within thumb reach and above the safe area: **Oggi** (today's day, by the device's local date; the tab exists only while the trip is ongoing, so a planned or finished trip has three tabs), **Giorni** (sheet listing the days with their titles), **Guida** (sheet: Cibo, Arte, Storia, Consigli), **Altro** (sheet: Info & prenotazioni, Diario, Modifiche, Tutti i viaggi — the only way home on the phone).
- Day view: compact map at the top that expands to full screen and collapses again (a CSS state with an explicit close button; the Back button is not involved); stops as cards below. Collapsed, the map is static (no pan, no tap-to-activate) and shows only "Dove sono" and expand, in a row at the bottom right; expanded, it covers the whole screen (top bar and tab bar included), pans and zooms, and adds "Centra" and "Chiudi la mappa". Tapping a marker opens the stop detail.
- Stop detail: bottom sheet as today.
- Reorder: same on every layout. A **Riordina** button in the day header switches to a light list with a drag handle per row (`touch-action: none` on the handle only, fixes the problem noted in #29); **Fine riordino** leaves it. While reordering, markers and cards do not open the detail. On the phone the compact map is hidden while reordering, to give the list the room; on desktop it stays.

Tablet (768–1023 px): phone navigation pattern (bottom bar), content wider with guide cards in 2 columns; on the day view list and map side by side only in landscape (≥ 900 px wide) as a plain two-column grid with a non-sticky map, otherwise stacked like the phone.

Home (all trips): featured trip on top; other trips in a grid (1 column on phone, 2 on tablet, 3 on desktop), grouped as today (in corso / prossimi / idee / passati). Each trip appears once. The card says **Apri il viaggio**; it opens today's day for an ongoing trip and Info & prenotazioni otherwise.

### Controls

What stays, what goes and what changes, from an audit of every button checked against the code (Antonio: remove duplicate and useless buttons).

Removed:
- Top-bar section links and the "Itinerario" dropdown, the pill row (`ChipBar`), the hamburger "Menu" and the `Drawer`: three copies of the same navigation, replaced by one per layout.
- Map header row "Mappa del giorno" (text only, costs a row).
- In the stop detail, the place tabs and "Vedi tutti": all places are shown one after another, and the place-name chips at the top jump to each.
- On desktop, "← Precedente / Successiva →" in the stop detail (the list is next to the panel).
- A guide filter row with only "Tutti" (shown only when there are at least two categories).
- Image zoom on stop cards (it stays in the detail).

Moved:
- "Elimina tappa" goes inside edit mode, at the bottom of the form, styled as a danger action and still confirmed with `ConfirmDialog`.
- "Centra" and "Dove sono" become icon buttons (≥ 44 px, Italian aria-labels) over the map; on the phone the expand/collapse button joins them.
- "Apri percorso in Google Maps" goes in the day header as "Percorso in Google Maps".
- The revision log leaves the content row and goes into the Viaggio group (desktop) and Altro (phone). It is the only undo, so it must stay one tap from the menu.

Renamed (one label per destination, everywhere):
- "Storico" / "Storico modifiche" → **Modifiche** (page heading "Modifiche al piano"); the delete confirmation says "Potrai ripristinarla da Modifiche". Route id `history-log` stays.
- "Tips" / "Tips & Curiosità" → **Consigli**; "Info" / "Info & Prenotazioni" → **Info & prenotazioni**.
- Reorder toggle "Fatto" → **Fine riordino** (it clashed with "Segna come fatta").

Kept as they are: check toggle, note form, Modifica/Salva/Annulla, "Sposta in" (the only cross-day move), "Ripristina", guide filters with «Tutti», jump tags from Storia to a stop, ✕ + backdrop + Esc on sheets and the lightbox, the geolocation notice ✕ (hit area ≥ 44 px), "← Tutti i viaggi" and "Riprova" on the error page. On the phone, "Precedente / Successiva" stay as two icon arrows with "2/6".

Fixed while there:
- Edit mode: Prev/Next and the note form are hidden; closing with ✕, backdrop or Esc with unsaved changes asks first; edit, delete and note errors are shown separately.
- The stop title button no longer fires "open" twice inside a clickable card.
- History load error gets "Riprova"; a trip that does not exist shows no "Riprova" and points to its days, not Info.

### Styling structure

- `src/web/styles/`: `tokens.css` (spacing scale, type scale, radii, shadows, z-index, breakpoints documented), `base.css` reduced to reset, typography and theme-variable defaults, `layout.css` for the app shells (desktop grid, phone bars, safe areas).
- Each component keeps its own styles in its `<style>` block. No component style lives in the global files.
- Breakpoints: 768 px and 1024 px (plus 900 px for the tablet landscape map), written as plain media queries.

### Behaviour that must not change

Checks (queue, optimistic tick, reload on failure), notes, stop edit and delete with confirmation, reorder saving, history restore with the "Annullata la modifica #N" wording, guide filters resetting to «Tutti», map notices (tiles, geolocation, offline), "Dove sono", rich text, theme per trip, focus management in dialogs and sheets.

## Mockup

Approved by Antonio: [2026-12-16-frontend-redesign-mockup.html](2026-12-16-frontend-redesign-mockup.html) (static, open in a browser; 10 screens, desktop and phone side by side). It is the visual reference for layout, controls and labels. Guide entries, other trips and the revision list in it are placeholders; the map is a drawing.

## Left to the builder

Component breakdown and names, exact token values, animation details, how the sidebar and sheets share the navigation model (a pure `navigation.ts` in `src/web/lib` with tests is expected; it reuses `effectiveStatus` from `lib/home.ts` for "ongoing"), and the order in which screens are migrated.

Calls made by Claude while writing this (Antonio can overturn any): sidebar days as one scrolling list; the Oggi tab only while a trip is ongoing; marker click highlights on desktop and opens the detail on the phone; one stop-detail component in two presentations; the reorder toggle kept on every layout; the phone map expand as a CSS state; "Modifiche" as the new name; stacked places instead of place tabs; idea trips get their own home group; screenshots taken by hand in Chrome, no Playwright.

Out of scope, noted: the diary shows trip-level notes but there is no way to add one (`api.addNote` is called only with a stop id).

## Verification

- Pure logic (navigation model, "Oggi" day choice, grid/grouping helpers) in `src/web/lib` with tests.
- `npm run typecheck`, `npm run check:web`, `npm test`, `npm run build` green.
- Visual check by the controller in a browser at 390, 768, 1024 and 1440 px for home, day view, stop detail, guide, info, diary and history, with screenshots in each PR.
- Real-iPhone check after deploy (#29 leftovers: map touch pan, reorder handle).
