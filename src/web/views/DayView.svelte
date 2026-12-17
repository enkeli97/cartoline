<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { getContext, tick, type Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { dndzone } from "svelte-dnd-action";
  import type { Day, Note, TripDoc } from "../../shared/trip.js";
  import { safeHttpUrl } from "../lib/format.js";
  import { api } from "../lib/api.js";
  import { sameOrder, withStopOrder, type UserInfo } from "../lib/editing.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import { dayMapMode, markerAction, type MapMode } from "../lib/day-map.js";
  import DayMap from "../components/DayMap.svelte";
  import StopCard from "../components/StopCard.svelte";
  import Icon from "../components/Icon.svelte";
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
  let pulseTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => () => clearTimeout(pulseTimer));

  // Layout by width: desktop puts the map in the shell's aside (sticky, full height); tablet
  // landscape puts it beside the list; phone and tablet portrait show a compact strip on top
  // that expands to full screen.
  const desktop = new MediaQuery("min-width: 1024px");
  const wide = new MediaQuery("min-width: 900px");
  let expanded = $state(false);
  const mapMode: MapMode = $derived(dayMapMode(wide.current, expanded));
  // Growing out of the phone layout drops the full-screen state.
  $effect(() => {
    if (wide.current) expanded = false;
  });
  // Stop under the pointer or with focus inside: its marker is highlighted.
  let hoverId = $state(null as string | null);

  const setAside = getContext<((s: Snippet | null) => void) | undefined>("cartoline:aside");
  $effect(() => {
    if (!setAside || !desktop.current) return;
    setAside(asideMap);
    return () => setAside(null);
  });
  // While reordering the map follows the in-progress order.
  const mapDay = $derived(reordering ? { ...day, stops: withStopOrder(day, order.map((o) => o.id)) } : day);
  const doneIds = $derived(new Set(checks.map((c) => c.stopId)));

  $effect(() => {
    day;
    reordering;
    tick().then(() => hydrateImages(root ?? null));
  });

  /** Scrolls a stop into view and pulses it briefly (history jump, marker click on a wide screen). */
  function pulseStop(id: string, block: ScrollLogicalPosition) {
    pulseId = null;
    tick().then(() => {
      root?.querySelector(`[data-stop-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth", block });
      pulseId = id;
      clearTimeout(pulseTimer);
      pulseTimer = setTimeout(() => (pulseId = null), 1800);
    });
  }

  // Jump from a history tag: scroll to the stop and highlight it briefly.
  $effect(() => {
    const id = focusStop;
    if (id) pulseStop(id, "start");
  });

  function openById(stopId: string) {
    const i = day.stops.findIndex((s) => s.id === stopId);
    if (i >= 0) openIndex = i;
  }

  // The map beside the list (panel) points at the card; on the phone a marker opens the detail.
  function onMarker(stopId: string) {
    if (markerAction(mapMode) === "pulse") pulseStop(stopId, "center");
    else openById(stopId);
  }

  function collapse() {
    expanded = false;
    // Back to the button that opened it.
    tick().then(() => root?.querySelector<HTMLElement>("[data-map-expand]")?.focus());
  }

  const gmaps = $derived(safeHttpUrl(day.gmapsUrl));
</script>

{#snippet asideMap()}
  <DayMap day={mapDay} {homeBase} {checks} mode="panel" highlight={hoverId} onmarker={onMarker} />
{/snippet}

<div class="day-view" class:split={wide.current && !desktop.current} bind:this={root}>
  <div class="day-main">
  {#if !wide.current && day.stops.length > 0}
    <DayMap day={mapDay} {homeBase} {checks} mode={mapMode} highlight={hoverId} onmarker={onMarker} onexpand={() => (expanded = true)} oncollapse={collapse} />
  {/if}
  <header class="day-head">
    <div class="section-kicker">{day.kicker}</div>
    <h2>{day.title}</h2>
    {#if day.intro}<p class="day-intro">{@html renderRichText(day.intro)}</p>{/if}
    {#if day.stops.length > 1 || gmaps}
      <div class="day-actions">
        {#if day.stops.length > 1}
          <button type="button" class="day-btn" class:on={reordering} aria-pressed={reordering} onclick={() => (reordering = !reordering)}>
            <Icon name={reordering ? "check" : "sort"} size={18} />{reordering ? "Fine riordino" : "Riordina"}
          </button>
        {/if}
        {#if gmaps}
          <a class="day-btn" href={gmaps} target="_blank" rel="noopener noreferrer"><Icon name="route" size={18} />Percorso in Google Maps</a>
        {/if}
      </div>
    {/if}
  </header>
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
      <StopCard
        {stop}
        index={i}
        done={doneIds.has(stop.id)}
        pulse={pulseId === stop.id}
        onopen={() => (openIndex = i)}
        ontoggle={(d) => ontoggle(stop.id, d)}
        onhover={(on) => (hoverId = on ? stop.id : hoverId === stop.id ? null : hoverId)}
      />
    {:else}
      <p class="empty-note">Nessuna tappa per questo giorno.</p>
    {/each}
  </div>
  {/if}
  </div>
  {#if wide.current && !desktop.current}
    <div class="day-map-col">{@render asideMap()}</div>
  {/if}
  {#if openIndex !== null && day.stops[openIndex]}
    <StopSheet {tripId} {days} {day} {notes} {users} {onchanged} index={openIndex} onnav={(i) => (openIndex = i)} onclose={() => (openIndex = null)} />
  {/if}
</div>

<style>
  .day-head { margin-bottom: 16px; }
  .day-head h2 {
    margin: 0 0 6px;
    font-family: var(--font-display);
    font-size: clamp(1.45rem, 4.6vw, 2.1rem);
    letter-spacing: -0.005em;
    color: var(--c-primary-deep);
    line-height: 1.15;
  }
  /* Phone: the top bar already shows the day title; keep this one for screen readers only. */
  @media (max-width: 767.98px) {
    .day-head h2 {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      padding: 0;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
      border: 0;
    }
  }
  .day-intro { margin: 0 0 14px; color: var(--muted); font-size: 0.92rem; max-width: 62ch; }
  .day-actions { display: flex; flex-wrap: wrap; gap: 10px; }
  .day-btn {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 0 16px;
    border-radius: var(--r-pill);
    border: 1.5px solid var(--border);
    background: var(--card);
    color: var(--c-primary-deep);
    font-family: var(--font-sans);
    font-size: 0.88rem;
    font-weight: 600;
    text-decoration: none;
    cursor: pointer;
    touch-action: manipulation;
  }
  .day-btn:active { transform: scale(0.97); }
  .day-btn.on { background: var(--c-accent); border-color: var(--c-accent); color: var(--c-on-accent); }

  .stop-list { display: flex; flex-direction: column; gap: 12px; container: stop-list / inline-size; }

  /* Reorder rows (Task 5 replaces this list). */
  .reorder-list { display: flex; flex-direction: column; gap: 8px; }
  .reorder-item {
    touch-action: none;
    user-select: none;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 56px;
    background: var(--card);
    border: 1px solid var(--border);
    border-left: 4px solid var(--c-accent);
    border-radius: 10px;
    padding: 6px 10px;
  }
  .reorder-item .reorder-title { flex: 1; min-width: 0; font-family: var(--font-display); color: var(--c-primary-deep); }
  .reorder-item .stop-num {
    flex: none;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--c-primary-soft);
    color: var(--c-primary-deep);
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .drag-handle { width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; touch-action: none; cursor: grab; font-size: 1.3rem; color: var(--muted); }

  /* Tablet landscape: list and map side by side, the map not sticky. */
  .day-view.split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 0.85fr);
    gap: 24px;
    align-items: start;
  }
  .day-map-col {
    height: min(70dvh, 560px);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }
</style>
