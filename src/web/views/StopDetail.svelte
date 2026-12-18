<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { tick } from "svelte";
  import type { Day, Note } from "../../shared/trip.js";
  import { formatStopTime } from "../lib/format.js";
  import { api, errorMessage, type StopPatch } from "../lib/api.js";
  import { holdReload } from "../lib/app-update.js";
  import { offline, sync } from "../lib/offline.js";
  import {
    checkStopTimes,
    deleteMessage,
    draftFrom,
    moveToDayIds,
    stopNotes,
    type StopDraft,
    type UserInfo,
  } from "../lib/editing.js";
  import { scrollBehavior } from "../lib/motion.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import { dialogFocus } from "../lib/focus.js";
  import Badge from "../components/Badge.svelte";
  import ImgFrame from "../components/ImgFrame.svelte";
  import NoteItem from "../components/NoteItem.svelte";
  import ConfirmDialog from "../components/ConfirmDialog.svelte";
  import Icon from "../components/Icon.svelte";

  // One stop detail, two presentations:
  //   panel — desktop, inside the shell's aside over the map; a region, no backdrop, no focus trap.
  //   sheet — phone and tablet, modal bottom sheet with backdrop, focus trap and prev/next arrows.
  // The open stop and the draft (edit fields, note) live in DayView, so switching presentation on
  // resize keeps them.

  let {
    tripId,
    days,
    day,
    index,
    notes,
    users,
    presentation,
    draft = $bindable(),
    onnav,
    onclose,
    onchanged,
    onerror,
    returnFocus,
    busy,
    onbusy,
    isCurrent,
  }: {
    tripId: string;
    days: Day[];
    day: Day;
    index: number;
    notes: Note[];
    users: UserInfo[];
    presentation: "panel" | "sheet";
    draft: StopDraft;
    /** Ask to show another stop of the day (DayView asks first if the form is dirty). */
    onnav: (index: number) => void;
    /** Ask to close (DayView asks first if the form is dirty). */
    onclose: () => void;
    /** Re-fetch the trip doc after a write. */
    onchanged: () => Promise<void>;
    /** Notice on the trip page, for a write that fails when its stop is no longer open. */
    onerror: (message: string) => void;
    /** Where focus goes when this presentation goes away; false leaves it (the other one takes over). */
    returnFocus: (from: "panel" | "sheet") => HTMLElement | null | false;
    /** A write is in flight. Kept in DayView so it survives the panel/sheet swap. */
    busy: boolean;
    onbusy: (busy: boolean) => void;
    /** Whether this stop is still the open one; checked after every await before touching the UI. */
    isCurrent: (stopId: string) => boolean;
  } = $props();

  const stop = $derived(day.stops[index]!);
  const sheet = $derived(presentation === "sheet");
  const editing = $derived(draft.editing);
  const myNotes = $derived(stopNotes(notes, stop.id));
  const time = $derived(formatStopTime(stop));
  const titleId = `stop-detail-title-${Math.random().toString(36).slice(2, 8)}`;

  let confirmDelete = $state(false);
  let body: HTMLElement | undefined = $state();
  let box: HTMLElement | undefined = $state();

  function startEdit() {
    draft = draftFrom(stop, day.id, draft.note);
  }
  function cancelEdit() {
    draft.editing = false;
    draft.editError = "";
    draft.deleteError = "";
  }

  /**
   * Runs a write for one stop. True only if it succeeded and that stop is still the open one:
   * the user may have moved on (or the stop vanished) while it was in flight, and then the result
   * must not touch the draft of whatever is open now. On failure the message goes to `field`,
   * or to the trip page if that stop is no longer open.
   */
  async function run(stopId: string, fn: () => Promise<void>, field: "editError" | "deleteError" | "noteError"): Promise<boolean> {
    onbusy(true);
    const release = holdReload(); // here, not in the view: the write goes on if the view goes away
    draft[field] = "";
    try {
      await fn();
      return isCurrent(stopId);
    } catch (e) {
      console.error("stop detail write failed", e);
      const message = errorMessage(e, field === "noteError" ? "Impossibile salvare la nota, riprova" : undefined);
      if (isCurrent(stopId)) draft[field] = message;
      else onerror(message);
      return false;
    } finally {
      release();
      onbusy(false);
    }
  }

  async function save() {
    const patch: StopPatch = {};
    const title = draft.title.trim();
    if (!title) {
      draft.editError = "Il titolo non può essere vuoto";
      return;
    }
    const timeError = checkStopTimes(draft.start, draft.end);
    if (timeError) {
      draft.editError = timeError;
      return;
    }
    if (title !== stop.title) patch.title = title;
    if ((draft.start || null) !== stop.startTime) patch.startTime = draft.start || null;
    if ((draft.end || null) !== stop.endTime) patch.endTime = draft.end || null;
    if ((draft.label.trim() || null) !== stop.timeLabel) patch.timeLabel = draft.label.trim() || null;
    const target = draft.day;
    const moving = target !== day.id;
    if (Object.keys(patch).length === 0 && !moving) {
      draft.editing = false;
      return;
    }
    const stopId = stop.id;
    // Read now: after the first await the props may belong to another page, even another trip.
    const ownTrip = tripId;
    const moved = moveToDayIds(days, target, stopId);
    const ok = await run(stopId, async () => {
      try {
        if (Object.keys(patch).length > 0) await api.editStop(ownTrip, stopId, patch);
        if (moving) await api.setDayStops(ownTrip, target, moved);
      } finally {
        // A partial success (edit saved, move failed) must still show up.
        await onchanged();
      }
    }, "editError");
    if (ok) {
      draft.editing = false;
      // The stop left this day: nothing to show here any more.
      if (moving) onclose();
    }
  }

  async function remove() {
    const stopId = stop.id;
    const ok = await run(stopId, async () => {
      await api.deleteStop(tripId, stopId);
      await onchanged();
    }, "deleteError");
    confirmDelete = false;
    if (ok) {
      draft.editing = false;
      onclose();
    }
  }

  async function addNote() {
    const text = draft.note.trim();
    if (!text) return;
    const { id, title } = stop;
    // Stored on this device and shown at once; the queue sends it, now or when the server is back.
    const ok = await run(id, () => sync.addNote(tripId, { id, title }, text), "noteError");
    if (ok) draft.note = "";
  }

  // A new stop or a switch between reading and editing starts at the top, with images loaded.
  $effect(() => {
    void stop.id;
    void editing;
    tick().then(() => {
      if (body) body.scrollTop = 0;
      hydrateImages(body ?? null);
      // The modal sheet keeps focus inside: an arrow that just became disabled, or a place that
      // left with the previous stop, would otherwise drop it on <body>.
      if (sheet && box && !box.contains(document.activeElement)) box.focus({ preventScroll: true });
    });
  });
  // A delete confirmation belongs to the stop it was asked for (errors live in the draft, which
  // DayView resets when the stop changes).
  $effect(() => {
    void stop.id;
    confirmDelete = false;
  });
  // The modal sheet holds the page still; the panel leaves the list scrollable beside it.
  $effect(() => {
    if (!sheet) return;
    document.body.classList.add("no-scroll");
    return () => document.body.classList.remove("no-scroll");
  });

  /** The place chips jump inside the detail's own scroll box (the page behind stays put). */
  function jumpTo(placeId: string) {
    const el = body?.querySelector<HTMLElement>(`#place-${CSS.escape(placeId)}`);
    if (!body || !el) return;
    const top = el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop - 8;
    body.scrollTo({ top, behavior: scrollBehavior() });
    el.focus({ preventScroll: true });
  }

  function onKey(e: KeyboardEvent) {
    // The lightbox and the confirmations handle their own Escape first.
    if (e.key === "Escape" && !document.querySelector(".lightbox, .confirm-backdrop")) onclose();
  }
</script>

<svelte:window onkeydown={onKey} />

{#snippet detail()}
  {#if sheet}<div class="sd-grab" aria-hidden="true"></div>{/if}
  <header class="sd-head">
    <div class="sd-bar">
      {#if sheet && !editing && day.stops.length > 1}
        <div class="sd-nav">
          <button type="button" class="sd-icon" aria-label="Tappa precedente" disabled={index === 0} onclick={() => onnav(index - 1)}><Icon name="left" /></button>
          <span class="sd-count">{index + 1}/{day.stops.length}</span>
          <button type="button" class="sd-icon" aria-label="Tappa successiva" disabled={index === day.stops.length - 1} onclick={() => onnav(index + 1)}><Icon name="right" /></button>
        </div>
      {/if}
      <button type="button" class="sd-icon sd-close" aria-label="Chiudi il dettaglio" onclick={onclose}><Icon name="close" /></button>
    </div>
    {#if editing}<div class="sd-kicker">Modifica tappa</div>{/if}
    <div class="sd-meta">
      <span class="sd-num" aria-hidden="true">{index + 1}</span>
      {#if time}<Badge type="time">{time}</Badge>{/if}
      {#if stop.badge}<Badge type={stop.badgeType}>{stop.badge}</Badge>{/if}
    </div>
    <h2 class="sd-title" id={titleId}>{stop.title}</h2>
    {#if !editing && stop.places.length > 1}
      <div class="sd-chips" role="group" aria-label="Vai al luogo">
        {#each stop.places as p (p.id)}
          <button type="button" class="sd-chip" onclick={() => jumpTo(p.id)}>{p.name}</button>
        {/each}
      </div>
    {/if}
  </header>

  <div class="sd-body" bind:this={body}>
    {#if editing}
      <form class="edit-form" onsubmit={(e) => { e.preventDefault(); save(); }}>
        <label>Titolo<input type="text" bind:value={draft.title} maxlength="200" required /></label>
        <div class="edit-row">
          <label>Inizio<input type="time" bind:value={draft.start} /></label>
          <label>Fine<input type="time" bind:value={draft.end} /></label>
        </div>
        <label>Etichetta orario<input type="text" bind:value={draft.label} maxlength="100" placeholder="es. Mattina" /></label>
        <label>
          Sposta in…
          <select bind:value={draft.day}>
            {#each days as d (d.id)}<option value={d.id}>{d.id === day.id ? `${d.title} (attuale)` : d.title}</option>{/each}
          </select>
        </label>
        {#if $offline}<p class="sd-offline" role="status">Sei offline: potrai salvare quando torna la connessione. Quello che hai scritto resta qui.</p>{/if}
        {#if draft.editError}<p class="form-error" role="alert">{draft.editError}</p>{/if}
        <div class="form-actions">
          <button type="submit" class="btn-primary" disabled={busy || $offline}>{busy ? "Salvataggio…" : "Salva"}</button>
          <button type="button" class="btn-ghost" disabled={busy} onclick={cancelEdit}>Annulla</button>
        </div>
      </form>
      <div class="sd-danger">
        <button type="button" class="btn-danger" disabled={busy || $offline} onclick={() => (confirmDelete = true)}>Elimina tappa</button>
        <p class="sd-danger-hint">Chiede conferma. Potrai ripristinarla da Modifiche.</p>
        {#if draft.deleteError}<p class="form-error" role="alert">{draft.deleteError}</p>{/if}
      </div>
    {:else}
      {#if stop.places.length === 0}
        {#if stop.summary}<div class="detail-box">{@html renderRichText(stop.summary)}</div>{:else}<p class="empty-note">Nessun dettaglio per questa tappa.</p>{/if}
      {/if}
      {#each stop.places as p (p.id)}
        <section class="place-block" id="place-{p.id}" tabindex="-1" aria-label={p.name}>
          {#if stop.places.length > 1}<h3>{p.name}</h3>{/if}
          <ImgFrame title={p.name} wiki={p.wiki} commons={p.commons} />
          {#if p.history}<div class="detail-box"><strong>Storia &amp; Contesto</strong>{@html renderRichText(p.history)}</div>{/if}
          {#if p.observe}<div class="detail-box"><strong>Cosa Osservare</strong>{@html renderRichText(p.observe)}</div>{/if}
          {#if p.curiosity}<div class="detail-box curiosity"><strong>Curiosità &amp; Aneddoti</strong>{@html renderRichText(p.curiosity)}</div>{/if}
          {#if p.tips}<div class="detail-box tip"><strong>Consigli Pratici</strong>{@html renderRichText(p.tips)}</div>{/if}
        </section>
      {/each}
      <section class="notes-section" aria-label="Note">
        <h3>Note</h3>
        {#each myNotes as n (n.id)}
          <NoteItem note={n} {users} />
        {:else}
          <p class="sd-empty">Nessuna nota.</p>
        {/each}
      </section>
    {/if}
  </div>

  {#if !editing}
    <div class="sd-foot">
      <form class="notes-add" onsubmit={(e) => { e.preventDefault(); addNote(); }}>
        <textarea bind:value={draft.note} maxlength="2000" rows={sheet ? 1 : 2} placeholder="Aggiungi una nota per questa tappa…" aria-label="Nuova nota"></textarea>
        {#if draft.noteError}<p class="form-error" role="alert">{draft.noteError}</p>{/if}
        <div class="sd-foot-actions">
          <button type="submit" class="btn-primary" disabled={busy || !draft.note.trim()}>Aggiungi nota</button>
          <button type="button" class="btn-ghost sd-edit" disabled={$offline} onclick={startEdit}><Icon name="edit" size={18} />Modifica</button>
        </div>
        {#if $offline}<p class="sd-offline" role="status">Sei offline: puoi spuntare e scrivere note, il programma si modifica con la connessione.</p>{/if}
      </form>
    </div>
  {/if}
{/snippet}

{#if sheet}
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
  <div class="sd-backdrop" onclick={(e) => e.target === e.currentTarget && onclose()}>
    <div class="sd sd-sheet" bind:this={box} role="dialog" aria-modal="true" aria-labelledby={titleId} use:dialogFocus={{ returnTo: () => returnFocus("sheet") }}>
      {@render detail()}
    </div>
  </div>
{:else}
  <div class="sd sd-panel" role="region" aria-labelledby={titleId} use:dialogFocus={{ trap: false, returnTo: () => returnFocus("panel") }}>
    {@render detail()}
  </div>
{/if}
{#if confirmDelete}
  <ConfirmDialog message={deleteMessage(stop.title)} confirmLabel="Elimina" busy={busy || $offline} onconfirm={remove} oncancel={() => (confirmDelete = false)} />
{/if}

<style>
  .sd {
    container: stop-detail / inline-size;
    background: var(--card);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .sd:focus { outline: none; }

  /* Desktop: over the map in the aside; the map is still there underneath and comes back on close. */
  .sd-panel {
    position: absolute;
    inset: 0;
    z-index: 2;
    box-shadow: -8px 0 30px rgba(0, 0, 0, 0.12);
    animation: sd-fade 0.18s ease-out;
  }
  @keyframes sd-fade { from { opacity: 0; transform: translateX(12px); } to { opacity: 1; transform: none; } }

  /* Phone and tablet: modal sheet from the bottom, above the full-screen map. */
  .sd-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-sheet);
    background: color-mix(in srgb, var(--c-primary-deep) 56%, transparent);
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }
  .sd-sheet {
    width: 100%;
    max-height: calc(100dvh - var(--safe-top) - 40px);
    border-radius: var(--r-xl) var(--r-xl) 0 0;
    box-shadow: var(--shadow-lg);
    padding-top: 8px;
    animation: sd-up 0.24s cubic-bezier(0.22, 1, 0.36, 1);
  }
  @keyframes sd-up { from { transform: translateY(36px); opacity: 0.4; } to { transform: none; opacity: 1; } }
  @media (min-width: 720px) {
    .sd-backdrop { align-items: center; padding: 20px; }
    .sd-sheet { max-width: 720px; max-height: 88dvh; border-radius: var(--r-lg); padding-top: 0; }
  }
  .sd-grab { width: 42px; height: 5px; border-radius: 5px; background: var(--border); margin: 0 auto 2px; flex: none; }
  @media (min-width: 720px) {
    .sd-grab { display: none; }
  }

  .sd-head {
    flex: none;
    position: relative;
    padding: 6px 18px 12px;
    border-bottom: 1px solid var(--border);
    border-top: 3px solid var(--c-accent);
  }
  .sd-sheet .sd-head { border-top: none; }
  .sd-bar { display: flex; align-items: center; justify-content: space-between; min-height: 44px; }
  .sd-nav { display: flex; align-items: center; gap: 4px; }
  .sd-count { font-family: var(--font-mono); font-size: var(--fs-sm); font-weight: 600; color: var(--muted); min-width: 40px; text-align: center; }
  .sd-icon {
    width: 44px;
    height: 44px;
    border-radius: var(--r-md);
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--c-primary-deep);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    touch-action: manipulation;
  }
  .sd-icon:disabled { opacity: 0.35; cursor: not-allowed; }
  .sd-close { margin-left: auto; }
  /* Panel: the close button sits in the corner, the title takes the full head. */
  .sd-panel .sd-bar { position: absolute; top: 10px; right: 10px; min-height: 0; }
  .sd-panel .sd-head { padding: 18px 64px 14px 22px; }

  .sd-kicker {
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--c-accent-ink);
    margin-bottom: 4px;
  }
  .sd-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .sd-num {
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: var(--c-primary-deep);
    color: #fff;
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  .sd-title {
    margin: 6px 0 0;
    font-family: var(--font-display);
    font-size: 1.3rem;
    line-height: 1.18;
    color: var(--c-primary-deep);
  }
  .sd-panel .sd-title { font-size: 1.55rem; }

  .sd-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  .sd-chip {
    min-height: 44px;
    padding: 0 14px;
    border-radius: var(--r-pill);
    border: 1.5px solid var(--border);
    background: var(--card-alt);
    color: var(--c-primary-deep);
    font-family: var(--font-sans);
    font-size: var(--fs-sm);
    font-weight: 600;
    cursor: pointer;
    touch-action: manipulation;
  }
  /* Narrow detail (phone sheet, panel on a small desktop): one scrolling row, so the chips do
     not push the places down. */
  @container stop-detail (max-width: 479.98px) {
    .sd-chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin-right: -18px; padding-right: 18px; }
    .sd-chips::-webkit-scrollbar { display: none; }
  }
  .sd-chip { flex: none; white-space: nowrap; }
  .sd-chip:hover { border-color: var(--c-accent); }
  .sd-chip:active { transform: scale(0.97); }

  .sd-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 16px 18px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .sd-panel .sd-body { padding: 16px 22px; }
  /* Edit mode has no foot: the form itself stays clear of the home indicator. */
  .sd-sheet .sd-body:last-child { padding-bottom: calc(16px + var(--safe-bottom)); }

  .place-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-bottom: 16px;
    border-bottom: 1px dashed var(--border);
    scroll-margin-top: 8px;
  }
  .place-block:focus { outline: none; }
  .place-block h3 { margin: 0; font-family: var(--font-display); font-size: 1.12rem; color: var(--c-primary-deep); }
  .place-block :global(.img-frame) { height: 200px; }
  .detail-box {
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 11px 13px;
    font-size: 0.9rem;
  }
  .detail-box strong {
    display: block;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--c-primary-deep);
    margin-bottom: 4px;
  }
  .detail-box.curiosity { background: var(--c-accent-soft); border-color: color-mix(in srgb, var(--c-accent) 35%, var(--c-accent-soft)); }
  .detail-box.curiosity strong { color: var(--c-accent-ink); }
  .detail-box.tip { background: var(--brick-soft); border-color: color-mix(in srgb, var(--brick) 30%, var(--brick-soft)); }
  .detail-box.tip strong { color: var(--brick); }

  .edit-form { display: flex; flex-direction: column; gap: 12px; }
  .edit-form label {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-family: var(--font-mono);
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--c-primary-deep);
  }
  .edit-form input, .edit-form select, .notes-add textarea {
    min-height: 44px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--card);
    font-family: var(--font-sans);
    font-size: 1rem;
    color: var(--ink);
    text-transform: none;
    letter-spacing: 0;
  }
  .edit-row { display: flex; gap: 10px; }
  .edit-row > label { flex: 1; min-width: 0; }
  .form-actions { display: flex; gap: 10px; }
  .form-actions button { flex: 1; }

  .notes-section h3 { margin: 0 0 8px; font-family: var(--font-display); font-size: 1.05rem; color: var(--c-primary-deep); }
  .sd-empty { margin: 0; color: var(--muted); font-size: 0.9rem; }

  .sd-danger { border-top: 1px dashed var(--border); padding-top: 16px; display: flex; flex-direction: column; gap: 8px; }
  .sd-danger-hint { margin: 0; color: var(--muted); font-size: var(--fs-2xs); text-align: center; }

  .sd-foot {
    flex: none;
    border-top: 1px solid var(--border);
    background: var(--card-alt);
    padding: 10px 18px calc(10px + var(--safe-bottom));
  }
  .sd-panel .sd-foot { padding: 12px 22px; }
  .notes-add { display: flex; flex-direction: column; gap: 8px; }
  .notes-add textarea { width: 100%; resize: vertical; }
  .sd-panel .notes-add textarea { min-height: 64px; }
  .sd-foot-actions { display: flex; gap: 10px; }
  .sd-foot-actions .btn-primary { flex: 1; }
  .sd-offline { margin: 0; color: var(--muted); font-size: var(--fs-sm); }
  .sd-edit { display: inline-flex; align-items: center; gap: 6px; }
</style>
