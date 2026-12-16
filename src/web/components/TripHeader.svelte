<script lang="ts">
  import type { TripDoc } from "../../shared/trip.js";
  import { heroHeading } from "../lib/editing.js";
  import { localISODate } from "../lib/home.js";
  import { tripDatesLine } from "../lib/navigation.js";
  import MotifIcon from "./MotifIcon.svelte";

  let { trip, diary = false }: { trip: TripDoc; diary?: boolean } = $props();
  const heading = $derived(heroHeading(trip, diary ? "diary" : ""));
  const dates = $derived(tripDatesLine(trip, localISODate()));
</script>

<header class="trip-header">
  <div class="th-stripe" aria-hidden="true"></div>
  <MotifIcon name={trip.theme.motif} class="th-motif" strokeWidth={1.2} size="150" />
  <div class="th-inner">
    <p class="th-eyebrow">{heading.eyebrowOverride ?? dates}</p>
    <h1>{heading.title}</h1>
  </div>
</header>

<style>
  .trip-header {
    position: relative;
    overflow: hidden;
    color: #f8f5ee;
    background: linear-gradient(135deg, color-mix(in srgb, var(--c-primary-deep) 70%, #000) 0%, var(--c-primary-deep) 55%, var(--c-primary) 100%);
    border-bottom: 2px solid var(--c-accent-bright);
  }
  .th-stripe {
    height: 5px;
    background: var(--stripe);
  }
  .th-inner {
    position: relative;
    z-index: 1;
    padding: 12px var(--content-px, 32px) 14px;
  }
  .th-eyebrow {
    margin: 0;
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: color-mix(in srgb, var(--c-accent-bright) 55%, #fff);
  }
  h1 {
    margin: 2px 0 0;
    font-family: var(--font-display);
    font-size: var(--fs-2xl);
    font-weight: 700;
    line-height: 1.1;
    color: #fff;
    overflow-wrap: anywhere;
  }
  .trip-header :global(.th-motif) {
    position: absolute;
    right: 24px;
    top: -18px;
    opacity: 0.1;
    color: var(--c-accent-bright);
    pointer-events: none;
  }
</style>
