# Cartoline — brand identity: design

Date: 2026-12-17. Owner: Antonio. Status: approved by Antonio on 2026-12-18.

Home mockup: `2026-12-17-brand-identity-mockup.html` next to this file (option B). All mockups from the design session (local only): `.superpowers/brainstorm/43810-1797468135/content/` — `identita-a-piu-c.html` (option 2), `logo-retro-rifinito.html` (option b), `home-cartoline.html` (option B).

## 1. Intent

The app is now called Cartoline (#71), but the name lives almost nowhere: only the browser tab title and the iOS home-screen title (`src/web/index.html`). There is no logo, no real app icon (iOS shows a generic one), no manifest, no favicon. The home says "Antonio & Francesca / I nostri viaggi" and shows trips as generic cards (`src/web/views/TripList.svelte`, `src/web/components/TripCard.svelte`).

Antonio wants Cartoline to feel like **warmth and travel memories**: the couple's album of trips, a box of postcards. It must never feel like a cold tourist app. At the same time every trip — every "cartolina" — keeps its own place-bound identity (colours, display font, stripe, motif), as the Dublin guide does today.

The brand is for Antonio and Francesca only (the app is never public). It is about recognising their app on the phone and feeling that it is theirs, not about marketing.

## 2. Goals, non-goals, anti-goals

Goals:
- A brand **frame** ("cornice") with a stable identity: logo, wordmark, frame palette, airmail stripe.
- A real app icon, web manifest and favicon.
- The home becomes a **collection of postcards** scattered on a table: each trip a postcard with the stamp of its city; past trips have the stamp cancelled with a postmark.
- The brand reaches every place where the app speaks as itself: home, OAuth login and error pages, loading and empty states, the way back to the home from a trip.
- A short brand guide, so future agents and Antonio apply it the same way.

Non-goals:
- No change to the trip theme model (`Theme` in `src/shared/trip.ts`), the API, the MCP tools or the data. No new field.
- No restyle of the inside of a trip (day view, guide, diary): those pages stay themed by the trip.
- No "back of the postcard" for past trips (mockup C of the home was not chosen).
- No marketing material, no public landing page.

Anti-goals (a failure even if it works):
- The frame competes with or recolours the trips: a Lisbon postcard must look like Lisbon, not like Cartoline.
- A cold, generic travel-app look (stock map pins, globe icons, flat corporate blue).
- Decoration that hurts use: tilted cards that are hard to tap or read on a 390 px phone, motion for users who asked for reduced motion.
- A duplicated control (Antonio's rule: one entry point per function and layout).

## 3. Constraints

- Every user-visible string is Italian; code, comments, commits English.
- No new runtime dependency; nothing that needs AVX. Icons are generated once on the Mac and committed as files, so neither the build nor the server needs an image tool.
- iOS requires a PNG `apple-touch-icon` (it ignores SVG); the manifest needs 192 and 512 px PNGs, and a maskable one.
- The server already serves `.png`, `.svg`, `.ico`, `.webmanifest` from `dist/web` (`src/server/http/static.ts`); Vite's `root` is `src/web`, so a `src/web/public/` directory is copied to `dist/web` as is.
- The OAuth pages (`src/server/oauth/login-page.ts`) send `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; …`. Inline `<svg>` markup and inline CSS are allowed; web fonts and image URLs are not. The CSP must not be loosened for branding. These pages are public surface: the change gets a `security-reviewer` pass.
- `.claude/rules/web-ui.md` stays binding (theme only via `applyTheme`, 44 px tap targets, safe areas, 390 px check).
- Hash routes stay as they are.

## 4. Approaches considered

Identity direction (shown side by side):
- A. **Postmark** — circular cancellation mark with waves; blue-black ink and postal red on ivory paper.
- B. **Stamp** — perforated stamp with a small horizon; sepia, terracotta, sage.
- C. **Airmail, handwritten** — italic wordmark, red-and-blue airmail stripes, night blue.
- **Chosen: A with a touch of C**, at dose "2": postmark red, italic wordmark, night blue ink, and the airmail stripes only in the frame (top of the home, border of the app icon), never on the postcards. Rejected doses: "1" (italic only, no stripes) and "3" (airmail border on every postcard: ties trips together but touches their identity).

Logo (six ideas): postmark ring; "the C is the postmark"; **the back of a postcard**; two postmarks with A and F; cancelled stamp; italic C on waves. **Chosen: the back of a postcard**, then refined to the **"essenziale"** version (fewer lines, thicker strokes, solid red stamp), which reads down to 16 px. Rejected: the detailed version (a blur under 32 px) and the version with a postmark spilling over the edge.

Home layout: A. orderly grid; **B. scattered on the table (chosen)**; C. past trips show their back with a handwritten line (needs a new text per trip).

Delivery: one issue; two issues (identity, then home); **a full plan with its milestone and one issue per part (chosen by Antonio)**.

## 5. Design

### 5.1 Frame palette and type

| Token | Hex | Use |
|---|---|---|
| carta (paper) | `#F7F2E7` | frame background: home, OAuth pages, app icon, empty states |
| blu notte (night blue) | `#1F3642` | wordmark, frame text, logo outline, primary buttons in the frame |
| rosso timbro (postmark red) | `#B5452F` | logo stamp, postmarks, frame accents |
| blu posta (airmail blue) | `#3C5A99` | logo handwriting lines, kicker text, airmail stripe |
| rosso posta aerea | `#C8423B` | airmail stripe only |

- **Airmail stripe**: diagonal 135° repeating bands red / gap / blue / gap (about 9 / 4 / 9 / 4 px at 6 px height). One CSS custom property (e.g. `--airmail`) holds the gradient so every use is identical.
- **Wordmark**: "Cartoline" in Fraunces italic, weight 500, night blue. Fraunces is already loaded by `index.html`; the italic is one of the files the app serves itself (`src/web/assets/fonts`, #27). On the OAuth pages (no web fonts) the wordmark falls back to `Georgia, serif` italic.
- **Kicker**: IBM Plex Mono, uppercase, letter-spaced, airmail blue: "ANTONIO & FRANCESCA".
- Frame tokens live in `src/web/styles/tokens.css` (trip-independent tokens), separate from theme variables. They are used only by frame UI, never by trip pages.
- `DEFAULT_PAPER` (paper of a trip that sets none, `src/web/lib/theme.ts`) and the base `--c-paper`/`--bg` in `base.css` move from `#F5F1E8` to `#F7F2E7`, so the frame and an unthemed trip share one paper. The difference is barely visible; trips with their own `paper` are untouched. Proposed by Claude, accepted by Antonio.

### 5.2 Logo

The back of a postcard, slightly tilted (−7°), on a 64×64 grid: white card with night-blue rounded outline (stroke 3), a vertical divider, two address lines on the right, a solid postmark-red stamp top right, two airmail-blue wavy "handwriting" lines on the left. The exact geometry is the "essenziale" (b) symbol in `logo-retro-rifinito.html`; the builder copies it from there into `src/web/public/brand/logo.svg` (source of truth) and into a Svelte component `BrandMark.svelte` (inline SVG, `aria-hidden` when next to the wordmark, `role="img"` + `aria-label="Cartoline"` when alone).

One drawing for every size; no separate small version.

Lockup: logo left, wordmark right, kicker under the wordmark.

### 5.3 App icon, manifest, favicon

- **App icon** (square, full bleed — iOS and Android round the corners themselves): paper background, airmail stripe border inset on all four sides, logo centred. Files in `src/web/public/`: `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (logo inside the 80 % safe zone, stripe border kept outside the logo), `favicon.svg` (the logo alone, no border), `favicon-32.png`.
- PNGs are rendered once on the Mac from an SVG master (`src/web/public/brand/app-icon.svg`) with a tool available there (for example `rsvg-convert` from Homebrew or headless Chrome); the exact command goes in the brand guide so they can be regenerated. No script runs at build time.
- **Manifest** `src/web/public/manifest.webmanifest`: `name` and `short_name` "Cartoline", `lang` "it", `start_url` "/", `display` "standalone", `background_color` and `theme_color` `#F7F2E7`, the icons above.
- **Relation to #27** (offline PWA, Plan 5), *Claude's call*: this plan owns the manifest and the icons. #27 reuses them (`vite-plugin-pwa` with its own manifest generation off), and includes Fraunces italic when it hosts the fonts locally. The text of #27 is updated together with the new issues, after Antonio's yes.
- **`index.html`**: links to the manifest, `apple-touch-icon`, both favicons; `theme-color` default becomes `#F7F2E7` (trip pages keep overriding it through `TripShell`).

### 5.4 Home: a collection of postcards

Header (replaces "Antonio & Francesca / I nostri viaggi"):
- airmail stripe across the top (under the safe-area inset, replacing today's theme `--stripe` bar on the home);
- lockup: logo, wordmark "Cartoline" as the page `h1`, kicker "ANTONIO & FRANCESCA".

Postcards (replace `TripCard` and the featured card visually; same links and the same `featuredTrip` logic in `src/web/lib/home.ts`; since #94 past trips and ideas share one section, "Passati e idee": past trips newest first, then the ideas, and just "Passati" or "Idee" when there is only one kind):
- Landscape postcard, about 3:2, small radius (≈3 px), soft paper shadow. Front in the trip theme: gradient from a darker `primary` to `primary` itself, darkened further only when the light text needs it (`--c-front` in `theme.ts`), motif watermark, trip title in the trip's display font, dates in mono, the trip's stripe as a thin band at the bottom edge.
- **Featured** trip (ongoing or next): one large postcard on top with its badge ("In viaggio · giorno 2 di 3", "Tra 126 giorni"), as today. Today's side panel goes away: `theme.eyebrow`, when set, is written small on the postcard above the dates, and "Apri il viaggio →" is dropped because the whole postcard is the link. One postcard component with a large variant. Accepted by Antonio.
- **Tilt**: each postcard is rotated by a small angle derived deterministically from the trip id (so it never jumps between visits): within ±2.5° on desktop, ±1° under 768 px. On hover and keyboard focus the postcard straightens and lifts. With `prefers-reduced-motion: reduce` the straightening has no transition. Tilt never moves tap targets out of the card's box enough to matter; the whole card stays one link.
- **City stamp** ("francobollo"): a perforated stamp in the top-right corner, background the trip `primary`, motif drawn in the trip `accent` (or white, dark ink on a pale primary, when contrast is too low, reusing the contrast helpers in `theme.ts`). Built from the trip theme only: no new data.
- **Past trips** (`done` by `effectiveStatus`): the stamp is cancelled by a postmark (ring + waves, in paper colour over the card) carrying the place name and the last day, e.g. "DUBLINO" / "12·12·26". The place name is the trip `destination` up to the first comma, upper case, cut to fit (*Claude's call*). Today's strong desaturation of past cards (`saturate(0.35)`) is reduced to a light fade so the postcard still looks like itself (accepted by Antonio).
- **Ideas** (`idea`): a blank postcard, lower on the phone (about 5:2) — paper background, dashed border, dashed empty stamp outline with the motif in a muted tone, "Date da decidere" when there are no dates worth showing (*Claude's call*: shown when the status is `idea`).
- Postmarks and stamps are decorative (`aria-hidden`); the status stays readable as text (section titles, badge, "Date da decidere", and a "Viaggio passato" for screen readers on past trips).
- Empty home ("Ancora nessun viaggio"): the compass is replaced by a blank postcard with the logo; the text stays.
- Loading skeletons take the postcard shape and the paper tones.

### 5.5 Inside a trip: the way home

The trip pages keep their theme. The existing "Tutti i viaggi" control (desktop: `Sidebar.svelte` `.sb-home`; phone: the entry in `NavSheet.svelte`) gets the small logo in place of its generic icon, so the way back to the collection is recognisably Cartoline. No new control is added (*Claude's call*). The "← Tutti i viaggi" buttons on trip error states in `TripShell.svelte` stay as they are.

### 5.6 OAuth login and error pages

`login-page.ts` is restyled with the frame: paper background, airmail stripe at the top (inline CSS gradient), logo as inline SVG above the title, wordmark-style title in Georgia italic, night-blue button, postmark-red error text. Text and form fields are unchanged; the CSP and the other headers are unchanged. `security-reviewer` reviews the change.

### 5.7 Brand guide

`docs/brand.md` (English, like the other docs; Italian strings quoted as they appear): the intent in two lines, the frame-vs-trip rule, palette, airmail stripe, type, logo and lockup with do/don't (never recolour the logo with a trip theme; never put the airmail stripe on a postcard or a trip page), icon files and the regeneration command. `.claude/rules/web-ui.md` gets one line: frame tokens only in frame UI (home, empty/loading states, OAuth pages, the home link), never on themed trip pages. `CLAUDE.md` points to `docs/brand.md`.

## 6. Plan shape (for the milestone and issues, drafted after approval)

One milestone, **Plan 8 · Identità di Cartoline** (the practical-info and tickets plan becomes Plan 7). Work starts after #58 is merged, because both touch `base.css`, the sidebar and `.claude/rules/web-ui.md`. One issue per part, in this order:

1. `feat(web)`: palette, logo and wordmark of Cartoline (5.1, 5.2, brand guide 5.7).
2. `chore(web)`: app icon, manifest and favicon (5.3). Depends on 1.
3. `feat(web)`: home as a collection of postcards — header, postcard, tilt, featured, ideas, empty and loading states (5.4 without stamps). Depends on 1.
4. `feat(web)`: city stamp and postmark of past trips (5.4 stamps). Depends on 3.
5. `feat(server)`: login and error pages with the brand (5.6), `security` label. Depends on 1 (palette and logo geometry only).
6. `feat(web)`: the way home inside a trip (5.5). Depends on 1.

## 7. Left to the builder

- Exact sizes, spacing and shadows of postcards at each breakpoint, within the mockups and the existing tokens.
- How the deterministic tilt is derived from the id (any stable hash).
- The perforation technique for the stamp (SVG mask or CSS), as long as it renders crisp on retina and needs no image file.
- How the postmark text is fitted (font size, truncation) for long place names.
- Tests: unit tests for pure helpers (tilt angle, place name for the postmark, stamp colour choice); component checks per the existing test rules; the OAuth page tests keep asserting the headers.
