---
paths:
  - "src/web/**"
  - "tests/web/**"
---
# Web app (`src/web`)

- **Look.** The editorial style of `legacy/dublino_26_antonio_francesca.html`. Colours, fonts, stripe and motif come only from the trip theme through CSS variables set by `applyTheme` (`src/web/lib/theme.ts`); no hard-coded trip colours in components. The Cartoline frame tokens (`--brand-*`, `--airmail` in `tokens.css`, see `docs/brand.md`) are for frame UI only (home, its empty and loading states, OAuth pages, the home link), never on themed trip pages.
- **Styles.** A component owns its styles in its `<style>`. `src/web/styles/` holds only `tokens.css` (tokens), `base.css` (theme-variable defaults, reset, focus ring, and the few shared classes: buttons, toast, skeleton, `.empty-note`, `.form-error`, `.visually-hidden`) and `layout.css` (app shells). Markup used by several views is a component (`SectionHead`, `Badge`, `CardGrid`, `GuideCard`, `NoteItem`, `StateBox`). `tests/web/styles.test.ts` fails on an unused class in `base.css` or `layout.css`.
- **Breakpoints.** Phone `< 768px`; tablet `768–1023px`, same navigation as the phone, with day list and map side by side from `900px`; desktop from `1024px`. Plain media queries in CSS, `new MediaQuery("min-width: 1024px")` in script.
- **One entry point per function and layout.** Desktop navigates from the sidebar only, phone and tablet from the bottom tab bar and its sheets; "Tutti i viaggi" is the only way home, the check is only on the stop card, undo is only in Modifiche. Do not add a second control for something that has one. A destination has the same label everywhere (`src/web/lib/navigation.ts`).
- **Motion.** `base.css` stops CSS animations under `prefers-reduced-motion`; motion started by a script (smooth scrolling, Leaflet pans) asks `src/web/lib/motion.ts`.
- **Text.** Every user-visible string is Italian. Code, identifiers and comments are English.
- **Rich text.** Long text fields (stop summary, place history/observe/curiosity/tips, day and trip intro, guide body and `extra.where`, booking details and planB, note bodies) are a minimal markdown subset (`**bold**`, `*italic*`, newline). They render only through `{@html renderRichText(text)}` (`src/web/lib/richtext.ts`, escape-first). No other `{@html}`. Titles, badges and names render as plain text.
- **Links.** Every href built from data goes through `safeHttpUrl` (`src/web/lib/format.ts`); a value that is not absolute http(s) renders no link.
- **Data flow.** `TripShell` owns the trip document. After a change to the plan, refresh the document from the server instead of patching state by hand. Checks and notes never call the API directly: they go through `sync` (`src/web/lib/offline.ts`), which queues them and shows them on top of the document.
- **Offline.** Read trips, the trip list and users through `sync` so they are cached. Plan edits are disabled while `$offline` is true. Only network failures and 502/503/504 count as offline (`isUnreachable`), never a 401. A view with unsaved input calls `holdReload()` (`src/web/lib/app-update.ts`), so an app update never reloads under it.
- **No third-party assets.** Fonts are in `src/web/assets/fonts`; nothing is loaded from Google. The service worker never caches `/api`, `/health` or other origins.
- **Map.** Leaflet with OpenStreetMap tiles from `src/web/lib/map-tiles.ts` (CARTO basemaps need an API key). Create the map only when its container has a size; `invalidateSize` and refit on resize; `map.remove()` on unmount. Three modes (`src/web/lib/day-map.ts`): `panel` (beside the list from 900 px; pans and zooms, a marker scrolls to its card), `compact` (strip above the list; static, so it never captures the page scroll, with only "Dove sono" and expand; hidden while reordering) and `full` (the strip expanded over the bars; pans and zooms, adds "Centra" and "Chiudi la mappa"). In `compact` and `full` a marker opens the stop detail. Offline the map gives way to the stop list or to Google Maps links.
- **Destructive actions** (delete a stop, restore a revision) always go through `ConfirmDialog`.
- **Errors** are shown to the user in Italian and logged with `console.error`; no empty `catch`.
- **Phone first.** Check at 390 px: tap targets at least 44 px, safe-area insets, no scroll trap on the map.
