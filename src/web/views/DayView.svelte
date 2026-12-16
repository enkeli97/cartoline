<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { tick } from "svelte";
  import type { Day, TripDoc } from "../../shared/trip.js";
  import { safeHttpUrl } from "../lib/format.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import DayMap from "../components/DayMap.svelte";
  import StopCard from "../components/StopCard.svelte";
  import StopSheet from "./StopSheet.svelte";

  let {
    day,
    homeBase,
    checks,
    focusStop = null,
    ontoggle,
  }: {
    day: Day;
    homeBase: TripDoc["homeBase"];
    checks: { stopId: string }[];
    focusStop?: string | null;
    ontoggle: (stopId: string, done: boolean) => void;
  } = $props();

  let root: HTMLElement | undefined = $state();
  let openIndex = $state(null as number | null);
  let pulseId = $state(null as string | null);
  const doneIds = $derived(new Set(checks.map((c) => c.stopId)));

  $effect(() => {
    day;
    tick().then(() => hydrateImages(root ?? null));
  });

  // Jump from a history tag: scroll to the stop and highlight it briefly.
  $effect(() => {
    const id = focusStop;
    if (!id) return;
    tick().then(() => {
      root?.querySelector(`[data-stop-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      pulseId = id;
      setTimeout(() => (pulseId = null), 1800);
    });
  });

  function openById(stopId: string) {
    const i = day.stops.findIndex((s) => s.id === stopId);
    if (i >= 0) openIndex = i;
  }
</script>

<div bind:this={root}>
  <div class="section-head">
    <div class="section-kicker">{day.kicker}</div>
    <h2>{day.title}</h2>
  </div>
  {#if day.intro}<p class="day-intro">{@html renderRichText(day.intro)}</p>{/if}
  {#if safeHttpUrl(day.gmapsUrl)}
    <p><a class="btn-gmaps" href={safeHttpUrl(day.gmapsUrl)} target="_blank" rel="noopener noreferrer">Apri percorso in Google Maps</a></p>
  {/if}
  {#if day.stops.length > 0}
    <DayMap {day} {homeBase} {checks} onopen={openById} />
  {/if}
  <div class="stop-list">
    {#each day.stops as stop, i (stop.id)}
      <StopCard {stop} index={i} done={doneIds.has(stop.id)} pulse={pulseId === stop.id} onopen={() => (openIndex = i)} ontoggle={(d) => ontoggle(stop.id, d)} />
    {:else}
      <p class="empty-note">Nessuna tappa per questo giorno.</p>
    {/each}
  </div>
  {#if openIndex !== null && day.stops[openIndex]}
    <StopSheet {day} index={openIndex} onnav={(i) => (openIndex = i)} onclose={() => (openIndex = null)} />
  {/if}
</div>
