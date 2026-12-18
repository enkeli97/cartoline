<script lang="ts">
  import type { TripPlan } from "../../shared/trip.js";
  import type { TripSummary } from "../lib/api.js";
  import { formatDateRange } from "../lib/format.js";
  import { postmarkLabel, tiltFor } from "../lib/postcard.js";
  import { toHash } from "../lib/router.js";
  import { themed } from "../lib/theme.js";
  import MotifIcon from "./MotifIcon.svelte";
  import Postmark from "./Postmark.svelte";
  import Stamp from "./Stamp.svelte";

  // `kind` is the section the trip belongs to today, which may differ from its stored status.
  let {
    trip,
    kind,
    large = false,
    badge,
  }: { trip: TripSummary; kind: TripPlan["status"]; large?: boolean; badge?: string } = $props();
</script>

<!-- The featured trip under way opens on today's day (or Info outside its days); any other on Info & prenotazioni. -->
<a
  class="postcard"
  class:large
  class:idea={kind === "idea"}
  class:done={kind === "done"}
  use:themed={trip.theme}
  style:--tilt={tiltFor(trip.id)}
  href={toHash({ name: "trip", tripId: trip.id, section: large && kind === "ongoing" ? "today" : "info" })}
>
  {#if kind !== "idea"}
    <span class="front" aria-hidden="true">
      <MotifIcon name={trip.theme?.motif} class="watermark" size={large ? 240 : 140} strokeWidth={1.1} />
      <span class="stripe"></span>
    </span>
  {/if}
  <span class="stamp-spot"><Stamp motif={trip.theme?.motif} {large} empty={kind === "idea"} /></span>
  <!-- The postmark is a drawing, and the section title may also cover ideas: say it in words. -->
  {#if kind === "done"}<span class="visually-hidden">Viaggio passato </span><span class="postmark-spot"><Postmark {...postmarkLabel(trip)} /></span>{/if}
  <span class="top">
    {#if badge}<span class="badge" class:live={kind === "ongoing"}>{badge}</span>{/if}
  </span>
  {#if large && trip.theme?.eyebrow}<span class="eyebrow">{trip.theme.eyebrow}</span>{/if}
  <span class="dates">{kind === "idea" ? "Date da decidere" : formatDateRange(trip.startDate, trip.endDate)}</span>
  <span class="title">{trip.title}</span>
  <span class="dest">{trip.destination}</span>
</a>

<style>
  .postcard {
    --tilt-max: 1deg;
    --pad: 16px;
    /* Kept free in the top-right corner, for the stamp. The postmark is no taller, and wider only on past trips, which have no badge. */
    --corner: 64px;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
    min-width: 0;
    /* A minimum: long text makes the card taller. Never `overflow: hidden` here, it would cut instead. */
    aspect-ratio: 3 / 2;
    padding: 0 var(--pad) 18px;
    border-radius: 3px;
    color: #f8f5ee;
    text-decoration: none;
    box-shadow: 0 1px 0 rgba(0, 0, 0, 0.05), 0 6px 16px -6px rgba(40, 30, 10, 0.35);
    transform: rotate(calc(var(--tilt) * var(--tilt-max)));
    transition: transform 0.18s ease;
  }
  .large { --pad: 20px; --corner: 96px; max-width: 560px; }
  @media (min-width: 768px) {
    .postcard { --tilt-max: 2.5deg; }
    .large { --pad: 26px; padding-bottom: 24px; }
  }

  .postcard:focus-visible {
    transform: translateY(-2px);
    outline: 3px solid var(--c-primary-deep);
    outline-offset: 3px;
  }
  @media (hover: hover) {
    .postcard:hover { transform: translateY(-2px); }
    /* A wider hover area while straight: a pointer on a tilted corner would otherwise fall off the card and make it flicker. */
    .postcard:hover::before { content: ""; position: absolute; inset: -14px; }
  }

  .front {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: inherit;
    /* Ends in the trip's own colour; applyTheme keeps --c-front dark enough for the light text. */
    background: linear-gradient(150deg, color-mix(in srgb, var(--c-front) 85%, #000), var(--c-front));
  }
  .front :global(.watermark) {
    position: absolute;
    right: -24px;
    bottom: -28px;
    opacity: 0.14; /* WATERMARK in theme.ts */
    color: var(--c-accent-bright);
  }
  .stripe { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: var(--stripe); }

  .stamp-spot, .postmark-spot { position: absolute; top: 9px; right: 9px; }
  .large .stamp-spot { top: 14px; right: 14px; }
  /* The ring stays on the card, left of the stamp, and the waves cross the stamp. */
  .postmark-spot { top: 0; right: 6px; }

  /* The text starts below the corner, and sits at the bottom when there is room. */
  .top {
    flex: none;
    min-height: var(--corner);
    margin: 0 calc(var(--corner) - var(--pad)) auto 0;
    padding-top: var(--pad);
  }
  .top, .eyebrow, .dates, .title, .dest { position: relative; overflow-wrap: anywhere; }
  .badge {
    display: inline-block;
    padding: 3px 8px;
    border-radius: 2px;
    background: var(--brand-paper);
    color: var(--brand-ink);
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }
  .live::before {
    content: "";
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-right: 7px;
    border-radius: 50%;
    background: currentColor;
    vertical-align: 1px;
    animation: pulseDot 1.6s ease-in-out infinite;
  }
  @keyframes pulseDot { 50% { opacity: 0.35; } }

  .eyebrow { font-size: var(--fs-sm); line-height: 1.35; }
  .dates {
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--c-front-accent);
  }
  .title { font-family: var(--font-display); font-size: var(--fs-xl); font-weight: 600; line-height: 1.1; }
  .large .title { font-size: clamp(1.9rem, 7vw, 2.6rem); }
  .dest { font-size: var(--fs-sm); line-height: 1.35; }
  .large .dest { font-size: 1rem; }

  /* Still a blank postcard. */
  .idea {
    border: 1.5px dashed color-mix(in srgb, var(--brand-ink) 45%, var(--brand-paper));
    background: var(--brand-paper);
    color: var(--brand-ink);
    box-shadow: none;
  }
  .idea .dates { color: inherit; }
  /* Mostly empty: on the phone, where it takes the whole width, it is lower than the others. */
  @media (max-width: 767.98px) {
    .idea { aspect-ratio: 5 / 2; }
  }
  .done { filter: saturate(0.85); }
</style>
