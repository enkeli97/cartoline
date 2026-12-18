# Cartoline brand guide

## Intent

Cartoline is the couple's album of trips: warmth and travel memories, a box of postcards. It is never a cold tourist app. It is for Antonio and Francesca only, so the brand is about recognising their app and feeling it is theirs.

## Frame and trips

Two layers, never mixed:

- **Frame**: the Cartoline identity. Home, its empty and loading states, the OAuth login and error pages, and the way-home link. Uses the `--brand-*` tokens and `--airmail` from `src/web/styles/tokens.css`.
- **Trips**: each trip keeps its own place-bound identity (primary, accent, display font, stripe, motif, paper) from its theme, set by `applyTheme`. Frame tokens never appear on a themed trip page.

A trip that sets its own `paper` is untouched by the frame. A trip without one shares the frame paper (`DEFAULT_PAPER`, `#F7F2E7`).

## Palette

| Token | Name | Hex | Use |
|---|---|---|---|
| `--brand-paper` | carta (paper) | `#F7F2E7` | frame background: home, OAuth pages, app icon, empty states |
| `--brand-ink` | blu notte (night blue) | `#1F3642` | wordmark, frame text, logo outline, primary buttons in the frame |
| `--brand-red` | rosso timbro (postmark red) | `#B5452F` | logo stamp, postmarks, frame accents |
| `--brand-blue` | blu posta (airmail blue) | `#3C5A99` | logo handwriting lines, kicker text, airmail stripe |
| (stripe only) | rosso posta aerea | `#C8423B` | airmail stripe only |

## Airmail stripe

Diagonal 135° repeating bands: red, gap, blue, gap (about 9 / 4 / 9 / 4 px at 6 px height). One custom property, `--airmail`, holds the gradient so every use is identical. Use it only in frame UI. Never put it on a postcard or a trip page.

## Type and lockup

- **Wordmark**: "Cartoline" in Fraunces italic, weight 500, night blue. On pages without web fonts (OAuth) it falls back to `Georgia, serif` italic.
- **Kicker**: IBM Plex Mono, uppercase, letter-spaced, airmail blue: "ANTONIO & FRANCESCA".
- **Lockup**: logo on the left, wordmark on the right, kicker under the wordmark.

## Logo do and don't

The logo is the back of a postcard tilted by -7° on a 64x64 grid. The source of truth is `src/web/public/brand/logo.svg`; `BrandMark.svelte` draws the same group, and `tests/web/brand.test.ts` fails if the copies drift.

- Do use one drawing for every size; there is no small version.
- Do use `BrandMark` with `label="Cartoline"` when alone, and without a label (decorative) next to the wordmark.
- Don't recolour the logo with a trip theme.
- Don't put the airmail stripe on a postcard or a trip page.
- Don't use frame tokens inside themed trip pages.
