<script lang="ts">
  import type { TripSummary } from "../lib/api.js";
  import { formatDateRange } from "../lib/format.js";
  import { toHash } from "../lib/router.js";
  import { themed } from "../lib/theme.js";
  import MotifIcon from "./MotifIcon.svelte";

  let { trip, past = false }: { trip: TripSummary; past?: boolean } = $props();
</script>

<!-- Grid cards always open Info & prenotazioni; only the featured ongoing trip opens today's day. -->
<a class="trip-card" class:past use:themed={trip.theme} href={toHash({ name: "trip", tripId: trip.id, section: "info" })}>
  <span class="tc-head">
    <MotifIcon name={trip.theme?.motif} class="tc-motif" size="88" strokeWidth={1.3} />
    <span class="tc-title">{trip.title}</span>
    <span class="tc-stripe" aria-hidden="true"></span>
  </span>
  <span class="tc-body">
    <span class="tc-text">
      <span class="tc-dest">{trip.destination}</span>
      <span class="tc-dates">{formatDateRange(trip.startDate, trip.endDate)}</span>
    </span>
    <span class="tc-cta" aria-hidden="true">Apri il viaggio</span>
  </span>
</a>

<style>
  .trip-card {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow: hidden;
    text-decoration: none;
    color: var(--ink);
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;
  }
  .trip-card:hover {
    transform: translateY(-2px);
    border-color: var(--c-primary);
    box-shadow: 0 10px 24px -16px var(--c-primary-deep);
  }
  .trip-card:focus-visible { outline: 3px solid var(--c-primary-deep); outline-offset: 2px; }
  .trip-card.past { filter: saturate(0.35); opacity: 0.85; }

  .tc-head {
    position: relative;
    overflow: hidden;
    display: flex;
    align-items: flex-end;
    min-height: 64px;
    padding: 14px 16px 16px;
    color: #fff;
    background: linear-gradient(135deg, var(--c-primary-deep), var(--c-primary));
  }
  @media (min-width: 768px) {
    .tc-head { min-height: 92px; }
  }
  .tc-title {
    position: relative;
    font-family: var(--font-display);
    font-size: var(--fs-xl);
    font-weight: 700;
    line-height: 1.15;
    overflow-wrap: anywhere;
  }
  .tc-stripe { position: absolute; left: 0; right: 0; bottom: 0; height: 4px; background: var(--stripe); }
  .trip-card :global(.tc-motif) {
    position: absolute;
    right: -10px;
    top: -14px;
    opacity: 0.2;
    color: var(--c-accent-bright);
    pointer-events: none;
  }

  .tc-body {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 12px 16px 14px;
  }
  .tc-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
  .tc-dest { color: var(--muted); font-size: var(--fs-md); }
  .tc-dates { font-family: var(--font-mono); font-size: var(--fs-xs); color: var(--c-accent-ink); }
  .tc-cta {
    flex: 0 0 auto;
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    padding: 0 14px;
    border-radius: var(--r-sm);
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--c-primary-deep);
    font-size: var(--fs-sm);
    font-weight: 600;
    white-space: nowrap;
  }
  .trip-card:hover .tc-cta { border-color: var(--c-primary); }
</style>
