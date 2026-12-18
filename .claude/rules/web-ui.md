---
paths:
  - "src/web/**"
  - "tests/web/**"
---
# Web app (`src/web`)

- **Look.** The editorial style of `legacy/dublino_26_antonio_francesca.html`. Colours, fonts, stripe and motif come only from the trip theme through CSS variables set by `applyTheme` (`src/web/lib/theme.ts`); no hard-coded trip colours in components. The Cartoline frame tokens (`--brand-*`, `--airmail` in `tokens.css`, see `docs/brand.md`) are for frame UI only (home, its empty and loading states, OAuth pages, the home link), never on themed trip pages.
- **Text.** Every user-visible string is Italian. Code, identifiers and comments are English.
- **Rich text.** Long text fields (stop summary, place history/observe/curiosity/tips, day and trip intro, guide body and `extra.where`, booking details and planB, note bodies) are a minimal markdown subset (`**bold**`, `*italic*`, newline). They render only through `{@html renderRichText(text)}` (`src/web/lib/richtext.ts`, escape-first). No other `{@html}`. Titles, badges and names render as plain text.
- **Links.** Every href built from data goes through `safeHttpUrl` (`src/web/lib/format.ts`); a value that is not absolute http(s) renders no link.
- **Data flow.** `TripShell` owns the trip document. After a write, refresh the document from the server instead of patching state by hand. Optimistic check toggles use `applyCheck`/`revertCheck` (`src/web/lib/checks.ts`).
- **Map.** Leaflet with OpenStreetMap tiles from `src/web/lib/map-tiles.ts` (CARTO basemaps need an API key). Create the map only when its container has a size; `invalidateSize` and refit on resize; `map.remove()` on unmount.
- **Destructive actions** (delete a stop, restore a revision) always go through `ConfirmDialog`.
- **Errors** are shown to the user in Italian and logged with `console.error`; no empty `catch`.
- **Phone first.** Check at 390 px: tap targets at least 44 px, safe-area insets, no scroll trap on the map.
