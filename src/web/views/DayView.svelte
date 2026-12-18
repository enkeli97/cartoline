<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { getContext, onDestroy, tick, untrack, type Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { SOURCES, TRIGGERS, type DndEvent } from "svelte-dnd-action";
  import type { Day, Note, TripDoc } from "../../shared/trip.js";
  import { mapsPointUrl, safeHttpUrl } from "../lib/format.js";
  import { api } from "../lib/api.js";
  import { holdReload } from "../lib/app-update.js";
  import { offline } from "../lib/offline.js";
  import { emptyDraft, LEAVE_CONFIRM, LEAVE_MESSAGE, leaveDecision, needsLeaveConfirm, withStopOrder, type UserInfo } from "../lib/editing.js";
  import { createOrderSaver, ORDER_LOST, orderErrorMessage } from "../lib/reorder.js";
  import { scrollBehavior } from "../lib/motion.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import { dayMapMode, markerAction, type MapMode } from "../lib/day-map.js";
  import DayMap from "../components/DayMap.svelte";
  import OfflineStops from "../components/OfflineStops.svelte";
  import ReorderList from "../components/ReorderList.svelte";
  import StopCard from "../components/StopCard.svelte";
  import Icon from "../components/Icon.svelte";
  import ConfirmDialog from "../components/ConfirmDialog.svelte";
  import StopDetail from "./StopDetail.svelte";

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

  // Props stay live after this view is gone and then follow the page that replaced it (`day` is
  // another day, or null). A write that outlives the view uses these instead: the trip and the day
  // it was opened for (the shell makes a new view for each), and the last document seen of that day.
  const { ownTrip, ownDay } = untrack(() => ({ ownTrip: tripId, ownDay: day.id }));
  let lastDay = untrack(() => day);
  function knownDay(): Day {
    const now = day as Day | null;
    if (now?.id === ownDay) lastDay = now;
    return lastDay;
  }
  let gone = false;
  onDestroy(() => (gone = true));

  // Reorder mode: light rows with a drag handle in place of the cards. With fewer than two stops
  // there is no button to leave it, so it ends by itself.
  let reorderOn = $state(false);
  const reordering = $derived(reorderOn && day.stops.length > 1);
  type Row = { id: string; title: string };
  let order = $state([] as Row[]);
  // A row is held: the list belongs to the drag library until it is let go.
  let held = $state(null as "pointer" | "keyboard" | null);
  let saving = $state(false);
  // Order accepted by the server but not yet in `day`; void as soon as a new document arrives.
  let saved = $state.raw(null as { day: Day; ids: string[] } | null);

  /** The day's rows in the given order; a stop the list does not know yet goes last. */
  function rowsIn(ids: string[]): Row[] {
    return withStopOrder(knownDay(), ids).map((s) => ({ id: s.id, title: s.title }));
  }
  function savedIds(): string[] {
    return saved?.day === knownDay() ? saved.ids : [];
  }
  const serverOrder = () => rowsIn(savedIds());
  $effect(() => {
    const rows = serverOrder();
    if ((reordering && held) || saving) return;
    order = rows;
  });

  const saveOrder = createOrderSaver({
    current: () => serverOrder().map((o) => o.id),
    save: async (ids) => {
      await api.setDayStops(ownTrip, ownDay, ids);
      saved = { day: knownDay(), ids };
    },
    refresh: () => onchanged(),
    failed: (err) => {
      console.error("reorder save failed", err);
      onerror(orderErrorMessage(err));
      // Back to the order on the server, unless a finger holds a row: letting it go saves again.
      if (!gone && held !== "pointer") order = serverOrder();
    },
  }, `${ownTrip}/${ownDay}`);

  // The library still reports the drop of a row whose list went away (offline): nothing to save then.
  function onConsider(e: CustomEvent<DndEvent<Row>>) {
    if (!reordering) return;
    const { source, trigger } = e.detail.info;
    if (trigger === TRIGGERS.DRAG_STOPPED) held = null;
    else held = source === SOURCES.KEYBOARD ? "keyboard" : "pointer";
    order = e.detail.items;
  }
  async function onFinalize(e: CustomEvent<DndEvent<Row>>) {
    if (!reordering) return;
    // The keyboard finalizes every step and keeps the row until it is dropped.
    if (e.detail.info.source === SOURCES.POINTER) held = null;
    // A refresh may have added or removed a stop while the row was held: ask for the day as it is now.
    order = rowsIn(e.detail.items.map((o) => o.id));
    saving = true;
    const release = holdReload(); // until the queue is empty, even if the view goes away
    await saveOrder(order.map((o) => o.id));
    release();
    saving = false;
  }

  // The day as the page shows it (cards, map, detail): in the order in progress, then in the saved
  // one until the document catches up.
  const shownDay = $derived.by(() => {
    const ids = reordering || saving ? order.map((o) => o.id) : savedIds();
    return ids.length > 0 ? { ...day, stops: withStopOrder(day, ids) } : day;
  });

  let toggleBtn: HTMLButtonElement | undefined = $state();
  function toggleReorder() {
    if (reordering) {
      setReorder(false);
      return;
    }
    // The open detail covers the map and belongs to the cards: it closes first, asking if needed.
    const next = leaveDecision(busy, unsavedEdits());
    if (next === "wait") return;
    if (next === "confirm") leaving = { to: null, reorder: true };
    else startReorder();
  }
  function startReorder() {
    if (openId) {
      lastShown = ""; // the focus goes to the button, not to the card
      showStop(null);
    }
    setReorder(true);
  }
  function setReorder(on: boolean) {
    held = null;
    hoverId = null;
    reorderOn = on;
    // The compact map above the button comes and goes: keep the button in view.
    tick().then(() => toggleBtn?.scrollIntoView({ block: "nearest" }));
  }

  let root: HTMLElement | undefined = $state();
  // The open stop, by id so a refresh or a reorder keeps it. Its draft (edit fields, note) lives
  // here too: the detail is a panel in the aside on desktop and a sheet on the phone, and a resize
  // across 1024 px swaps one for the other without losing either.
  let openId = $state(null as string | null);
  const openIndex = $derived(openId ? shownDay.stops.findIndex((s) => s.id === openId) : -1);
  let draft = $state(emptyDraft());
  // A write of the open stop is in flight; the stop cannot change until it is done.
  let busy = $state(false);
  // Where a close or a move to another stop wanted to go while the form had unsaved changes.
  let leaving = $state(null as { to: string | null; reorder?: boolean } | null);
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
  const doneIds = $derived(new Set(checks.map((c) => c.stopId)));

  // Offline the plan cannot change and there is no map to expand: reorder mode closes, and so does
  // the question that would open it. A row in the air is lost, so say it; a save under way answers
  // for itself (`failed`, or the order it saved).
  $effect(() => {
    if (!$offline) return;
    untrack(() => {
      if (held === "pointer") onerror(ORDER_LOST);
      held = null;
      reorderOn = false;
      expanded = false;
      if (leaving?.reorder) leaving = null;
    });
  });
  // No automatic update of the app under an edit or a note; writes in flight hold it themselves.
  const writing = $derived(reordering || draft.editing || draft.note.trim() !== "");
  $effect(() => (writing ? holdReload() : undefined));

  $effect(() => {
    day;
    reordering;
    tick().then(() => hydrateImages(root ?? null));
  });

  /** Scrolls a stop into view and pulses it briefly (history jump, marker click on a wide screen). */
  function pulseStop(id: string, block: ScrollLogicalPosition) {
    pulseId = null;
    tick().then(() => {
      root?.querySelector(`[data-stop-id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: scrollBehavior(), block });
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

  /** Shows another stop (or none). With unsaved edits it asks first; a clean form goes at once. */
  function requestOpen(to: string | null) {
    if (to === openId) return;
    const next = leaveDecision(busy, unsavedEdits());
    if (next === "wait") return;
    if (next === "confirm") leaving = { to };
    else showStop(to);
  }
  function unsavedEdits(): boolean {
    return needsLeaveConfirm(shownDay.stops[openIndex], day.id, draft);
  }

  // Leaving the day (sidebar, sheets, Back, another trip) asks too: App holds the guard.
  const registerLeaveGuard = getContext<((check: () => boolean) => () => void) | undefined>("viaggi:leave-guard");
  $effect(() => registerLeaveGuard?.(unsavedEdits));
  function showStop(to: string | null) {
    draft = emptyDraft();
    openId = to;
    if (to) lastShown = to;
  }
  async function confirmLeave() {
    const to = leaving?.to ?? null;
    const reorder = leaving?.reorder;
    // Close the confirmation first, so its focus return lands before the detail's.
    leaving = null;
    await tick();
    if (reorder) startReorder();
    else showStop(to);
  }
  function openById(stopId: string) {
    if (day.stops.some((s) => s.id === stopId)) requestOpen(stopId);
  }

  // A stop deleted or moved elsewhere (here or by a refresh) closes its detail.
  $effect(() => {
    if (openId && openIndex < 0) showStop(null);
  });

  /**
   * Focus when the detail goes away: nowhere if the width now asks for the other presentation
   * (it takes over on resize with the same stop), the full map's close button if the phone map is
   * still expanded (a marker opened it), the reorder button if that closed it, else the stop's card.
   * Runs in a teardown, where Svelte state reads give the values from before the change, so it
   * reads the live media query and the DOM instead.
   */
  let lastShown = "";
  function detailReturn(from: "panel" | "sheet"): HTMLElement | null | false {
    const now = window.matchMedia("(min-width: 1024px)").matches ? "panel" : "sheet";
    if (now !== from) return false;
    const mapClose = root?.querySelector<HTMLElement>(".day-map-wrap.full .map-close");
    if (mapClose) return mapClose;
    if (!lastShown) return toggleBtn ?? null;
    const sel = `[data-stop-id="${CSS.escape(lastShown)}"]`;
    return root?.querySelector<HTMLElement>(`${sel} .stop-open`) ?? root?.querySelector<HTMLElement>(sel) ?? null;
  }

  // The map beside the list (panel) points at the card; on the phone a marker opens the detail.
  function onMarker(stopId: string) {
    const action = markerAction(mapMode, reordering);
    if (action === "pulse") pulseStop(stopId, "center");
    else if (action === "open") openById(stopId);
  }

  function collapse() {
    expanded = false;
    // Back to the button that opened it.
    tick().then(() => root?.querySelector<HTMLElement>("[data-map-expand]")?.focus());
  }

  const gmaps = $derived(safeHttpUrl(day.gmapsUrl));
</script>

{#snippet stopDetail(presentation: "panel" | "sheet")}
  <StopDetail
    {tripId}
    {days}
    day={shownDay}
    {notes}
    {users}
    {onchanged}
    {onerror}
    {presentation}
    index={openIndex}
    bind:draft
    onnav={(i) => requestOpen(shownDay.stops[i]?.id ?? null)}
    onclose={() => requestOpen(null)}
    returnFocus={detailReturn}
    {busy}
    onbusy={(b) => (busy = b)}
    isCurrent={(id) => !gone && openId === id}
  />
{/snippet}

{#snippet asideMap()}
  <div class="aside-stack">
    {#if $offline}<OfflineStops day={shownDay} {homeBase} />{:else}<DayMap day={shownDay} {homeBase} {checks} mode="panel" highlight={hoverId} onmarker={onMarker} />{/if}
    {#if desktop.current && openIndex >= 0}{@render stopDetail("panel")}{/if}
  </div>
{/snippet}

<div class="day-view" class:split={wide.current && !desktop.current} bind:this={root}>
  <div class="day-main">
  {#if !wide.current && !$offline && day.stops.length > 0 && !reordering}
    <DayMap day={shownDay} {homeBase} {checks} mode={mapMode} highlight={hoverId} onmarker={onMarker} onexpand={() => (expanded = true)} oncollapse={collapse} />
  {/if}
  <header class="day-head">
    <div class="day-kicker">{day.kicker}</div>
    <h2>{day.title}</h2>
    {#if day.intro}<p class="day-intro">{@html renderRichText(day.intro)}</p>{/if}
    {#if day.stops.length > 1 || gmaps}
      <div class="day-actions">
        {#if day.stops.length > 1}
          <button type="button" class="day-btn" class:on={reordering} aria-pressed={reordering} disabled={$offline} bind:this={toggleBtn} onclick={toggleReorder}>
            <Icon name={reordering ? "check" : "sort"} size={18} />{reordering ? "Fine riordino" : "Riordina"}
          </button>
        {/if}
        {#if gmaps && !reordering}
          <a class="day-btn" href={gmaps} target="_blank" rel="noopener noreferrer"><Icon name="route" size={18} />Percorso in Google Maps</a>
        {/if}
        {#if $offline && day.stops.length > 1}<span class="day-offline">Offline il programma non si può modificare.</span>{/if}
      </div>
    {/if}
  </header>
  {#if reordering}
    <ReorderList items={order} onconsider={onConsider} onfinalize={onFinalize} />
  {:else}
  <div class="stop-list">
    {#each shownDay.stops as stop, i (stop.id)}
      <StopCard
        {stop}
        index={i}
        done={doneIds.has(stop.id)}
        pulse={pulseId === stop.id}
        open={desktop.current && openId === stop.id}
        mapsUrl={$offline && !wide.current ? mapsPointUrl(stop) : null}
        onopen={() => requestOpen(stop.id)}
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
  {#if !desktop.current && openIndex >= 0}{@render stopDetail("sheet")}{/if}
  {#if leaving}
    <ConfirmDialog message={LEAVE_MESSAGE} confirmLabel={LEAVE_CONFIRM} onconfirm={confirmLeave} oncancel={() => (leaving = null)} />
  {/if}
</div>

<style>
  .day-head { margin-bottom: 16px; }
  .day-kicker {
    margin-bottom: 4px;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--brick);
  }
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
  .day-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .day-offline { align-self: center; color: var(--muted); font-size: var(--fs-sm); }
  .day-btn { scroll-margin: calc(var(--topbar-h) + var(--safe-top) + 16px) 0 calc(var(--tabbar-h) + var(--safe-bottom) + 16px); }
  .day-btn:active { transform: scale(0.97); }
  .day-btn.on { background: var(--c-accent); border-color: var(--c-accent); color: var(--c-on-accent); }
  @media (max-width: 767.98px) {
    .day-btn.on { flex: 1; justify-content: center; }
  }

  .stop-list { display: flex; flex-direction: column; gap: 12px; container: stop-list / inline-size; }

  /* Tablet landscape: list and map side by side, the map not sticky. */
  .day-view.split {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 0.85fr);
    gap: 24px;
    align-items: start;
  }
  /* Desktop aside: the stop panel lies over the map, which stays mounted underneath. */
  .aside-stack { position: relative; height: 100%; }
  .day-map-col {
    height: min(70dvh, 560px);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
  }
</style>
