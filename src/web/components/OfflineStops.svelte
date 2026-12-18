<script lang="ts">
  import type { Day, TripDoc } from "../../shared/trip.js";
  import { formatStopTime, mapsPointUrl } from "../lib/format.js";

  // Offline there are no map tiles: the map column lists the stops, and Google Maps opens each one
  // with the areas downloaded there.
  let { day, homeBase }: { day: Day; homeBase: TripDoc["homeBase"] } = $props();
</script>

<section class="offline-stops" aria-label="Tappe del giorno, senza mappa">
  <p class="why">La mappa non è disponibile offline.</p>
  <ol>
    {#if homeBase}
      <li>
        <span class="num base" aria-hidden="true">H</span>
        <span class="name">{homeBase.name}</span>
        <a href={mapsPointUrl(homeBase)} target="_blank" rel="noopener noreferrer" aria-label={`Apri in Google Maps: ${homeBase.name}`}>Apri in Google Maps</a>
      </li>
    {/if}
    {#each day.stops as stop, i (stop.id)}
      {@const time = formatStopTime(stop)}
      <li>
        <span class="num" aria-hidden="true">{i + 1}</span>
        <span class="name">{stop.title}{#if time}<span class="time">{time}</span>{/if}</span>
        <a href={mapsPointUrl(stop)} target="_blank" rel="noopener noreferrer" aria-label={`Apri in Google Maps: ${stop.title}`}>Apri in Google Maps</a>
      </li>
    {/each}
  </ol>
</section>

<style>
  .offline-stops { height: 100%; overflow-y: auto; padding: 20px; background: var(--c-primary-soft); }
  .why { margin: 0 0 12px; color: var(--c-primary-deep); font-size: var(--fs-sm); }
  ol { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 8px; }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 12px;
    padding: 6px 14px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--r-sm);
  }
  .num {
    flex: none;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--c-primary);
    color: var(--c-on-primary);
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 600;
  }
  .num.base { background: var(--c-accent); color: var(--c-on-accent); }
  .name { flex: 1 1 140px; min-width: 0; font-weight: 600; font-size: var(--fs-md); overflow-wrap: anywhere; }
  .time { display: block; font-family: var(--font-mono); font-size: var(--fs-2xs); font-weight: 400; color: var(--muted); }
  a { display: inline-flex; align-items: center; min-height: 44px; color: var(--c-primary-deep); font-size: var(--fs-sm); font-weight: 600; }
</style>
