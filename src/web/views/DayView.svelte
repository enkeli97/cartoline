<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { tick } from "svelte";
  import { dndzone } from "svelte-dnd-action";
  import type { Day, Note, TripDoc } from "../../shared/trip.js";
  import { safeHttpUrl } from "../lib/format.js";
  import { api } from "../lib/api.js";
  import { sameOrder, withStopOrder, type UserInfo } from "../lib/editing.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import DayMap from "../components/DayMap.svelte";
  import StopCard from "../components/StopCard.svelte";
  import StopSheet from "./StopSheet.svelte";

  let {
    tripId,
    days,
    notes,
    users,
    day,
    homeBase,
    checks,
    focusStop = null,
    ontoggle,
    onchanged,
    onerror,
  }: {
    tripId: string;
    days: Day[];
    notes: Note[];
    users: UserInfo[];
    day: Day;
    homeBase: TripDoc["homeBase"];
    checks: { stopId: string }[];
    focusStop?: string | null;
    ontoggle: (stopId: string, done: boolean) => void;
    onchanged: () => Promise<void>;
    onerror: (message: string) => void;
  } = $props();

  // Reorder mode: a plain list of draggable rows (cards with images are too heavy to drag).
  let reordering = $state(false);
  let order = $state([] as { id: string; title: string }[]);
  $effect(() => {
    order = day.stops.map((s) => ({ id: s.id, title: s.title }));
  });
  function onConsider(e: CustomEvent<{ items: typeof order }>) {
    order = e.detail.items;
  }
  async function onFinalize(e: CustomEvent<{ items: typeof order }>) {
    order = e.detail.items;
    const ids = order.map((o) => o.id);
    if (sameOrder(ids, day.stops.map((s) => s.id))) return;
    try {
      await api.setDayStops(tripId, day.id, ids);
    } catch (err) {
      order = day.stops.map((s) => ({ id: s.id, title: s.title }));
      onerror(err instanceof Error ? err.message : "Errore di rete, riprova");
      return;
    }
    try {
      await onchanged();
    } catch (err) {
      onerror(err instanceof Error ? err.message : "Errore di rete, riprova");
    }
  }

  let root: HTMLElement | undefined = $state();
  let openIndex = $state(null as number | null);
  let pulseId = $state(null as string | null);
  // While reordering the map follows the in-progress order.
  const mapDay = $derived(reordering ? { ...day, stops: withStopOrder(day, order.map((o) => o.id)) } : day);
  const doneIds = $derived(new Set(checks.map((c) => c.stopId)));

  $effect(() => {
    day;
    reordering;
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
    <DayMap day={mapDay} {homeBase} {checks} onopen={openById} />
  {/if}
  {#if day.stops.length > 1}
    <div class="reorder-bar">
      <button type="button" class="btn-ghost" aria-pressed={reordering} onclick={() => (reordering = !reordering)}>{reordering ? "Fatto" : "Riordina"}</button>
    </div>
  {/if}
  {#if reordering}
    <div class="reorder-list" use:dndzone={{ items: order, flipDurationMs: 150, dropTargetStyle: {} }} onconsider={onConsider} onfinalize={onFinalize}>
      {#each order as o, i (o.id)}
        <div class="reorder-item" data-stop-id={o.id}>
          <span class="stop-num">{i + 1}</span>
          <span class="reorder-title">{o.title}</span>
          <span class="drag-handle" aria-label={`Trascina ${o.title}`} role="img">⠿</span>
        </div>
      {/each}
    </div>
  {:else}
  <div class="stop-list">
    {#each day.stops as stop, i (stop.id)}
      <StopCard {stop} index={i} done={doneIds.has(stop.id)} pulse={pulseId === stop.id} onopen={() => (openIndex = i)} ontoggle={(d) => ontoggle(stop.id, d)} />
    {:else}
      <p class="empty-note">Nessuna tappa per questo giorno.</p>
    {/each}
  </div>
  {/if}
  {#if openIndex !== null && day.stops[openIndex]}
    <StopSheet {tripId} {days} {day} {notes} {users} {onchanged} index={openIndex} onnav={(i) => (openIndex = i)} onclose={() => (openIndex = null)} />
  {/if}
</div>
