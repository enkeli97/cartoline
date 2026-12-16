# Viaggi — frontend redesign (desktop and phone)

Date: 2026-12-16. Owner: Antonio. Status: approved direction, to be planned.

## Intent

Antonio and Francesca use Viaggi on the phone while travelling and on a computer while preparing a trip. Today the web app is the phone layout stretched: on a computer everything sits in a ~660 px column in the middle of the screen, navigation appears twice (top links and a row of pills), the map and the stops are stacked so you never see both, and the guide shows two cards per row in a small space. Almost all styling lives in one 1330-line file (`src/web/styles/base.css`) written for the phone, which is why widening it does not work.

The goal is a frontend that is structured properly and works and looks good on both a computer and a phone, each with its own layout rather than one stretched from the other.

## Goals

- A real desktop layout (≥ 1024 px): side navigation, content, and on the day view a map that stays visible next to the stops.
- A phone layout (< 768 px) built for one hand: navigation at the bottom, map that opens and closes, stops as cards.
- A tablet range (768–1023 px) that degrades sensibly (see Layout).
- Clean styling structure: shared tokens and layout rules, component styles next to their components.
- Every existing function keeps working the same way: checks, notes, reorder, edit and delete of stops, history and restore, diary, guide filters, map, "Dove sono".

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

- Left sidebar (fixed width, full height, sticky): trip title, dates, progress, then groups **Giorni** (each day), **Guida** (Cibo, Arte, Storia, Consigli), **Viaggio** (Info & prenotazioni, Diario, Storico), and a link back to all trips. This replaces the top links, the pill row and the drawer.
- Day view: stops in the centre column, the map in a right column that is sticky and fills the viewport height. Hovering or focusing a stop highlights its marker; clicking a marker scrolls to and highlights the stop.
- Stop detail on desktop: opens in the right column over the map (panel with a close button), so the list stays visible; the map comes back on close.
- Other sections (guide, info, diary, history): content column with a comfortable maximum width; guide cards in a grid of 3–4 columns depending on width.
- The trip hero (title, theme stripe, motif) becomes a compact header at the top of the content column on desktop.

Phone (< 768 px), trip pages:

- Top bar: trip title (tap returns to all trips) and the current section/day name.
- Bottom tab bar, within thumb reach and above the safe area: **Oggi** (today's day if the trip is ongoing, otherwise the first day), **Giorni** (sheet listing the days), **Guida** (sheet: Cibo, Arte, Storia, Consigli), **Altro** (sheet: Info & prenotazioni, Diario, Storico, Tutti i viaggi).
- Day view: compact map at the top that expands to full screen and collapses again; stops as cards below. The map never captures the page scroll when collapsed.
- Stop detail: bottom sheet as today.
- Reorder: a visible drag handle on each card (fixes the `touch-action` problem noted in #29).

Tablet (768–1023 px): phone navigation pattern (bottom bar), content wider with guide cards in 2 columns; on the day view list and map side by side only in landscape (≥ 900 px wide), otherwise stacked like the phone.

Home (all trips): featured trip on top; other trips in a grid (1 column on phone, 2 on tablet, 3 on desktop), grouped as today (in corso / prossimi / passati).

### Styling structure

- `src/web/styles/`: `tokens.css` (spacing scale, type scale, radii, shadows, z-index, breakpoints documented), `base.css` reduced to reset, typography and theme-variable defaults, `layout.css` for the app shells (desktop grid, phone bars, safe areas).
- Each component keeps its own styles in its `<style>` block. No component style lives in the global files.
- Breakpoints: 768 px and 1024 px (plus 900 px for the tablet landscape map), written as plain media queries.

### Behaviour that must not change

Checks (queue, optimistic tick, reload on failure), notes, stop edit and delete with confirmation, reorder saving, history restore with the "Annullata la modifica #N" wording, guide filters resetting to «Tutti», map notices (tiles, geolocation, offline), "Dove sono", rich text, theme per trip, focus management in dialogs and sheets.

## Left to the builder

Component breakdown and names, exact token values, animation details, how the sidebar and sheets share the navigation model (a pure `navigation.ts` in `src/web/lib` with tests is expected), and the order in which screens are migrated.

## Verification

- Pure logic (navigation model, "Oggi" day choice, grid/grouping helpers) in `src/web/lib` with tests.
- `npm run typecheck`, `npm run check:web`, `npm test`, `npm run build` green.
- Visual check by the controller in a browser at 390, 768, 1024 and 1440 px for home, day view, stop detail, guide, info, diary and history, with screenshots in each PR.
- Real-iPhone check after deploy (#29 leftovers: map touch pan, reorder handle).
