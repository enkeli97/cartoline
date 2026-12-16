<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { tick } from "svelte";
  import type { Day, Note } from "../../shared/trip.js";
  import { formatStopTime } from "../lib/format.js";
  import { api, type StopPatch } from "../lib/api.js";
  import { actorLabel, checkStopTimes, deleteMessage, formatWhen, moveToDayIds, stopNotes, type UserInfo } from "../lib/editing.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import { dialogFocus } from "../lib/focus.js";
  import ImgFrame from "../components/ImgFrame.svelte";
  import ConfirmDialog from "../components/ConfirmDialog.svelte";

  let {
    tripId,
    days,
    day,
    index,
    notes,
    users,
    onnav,
    onclose,
    onchanged,
  }: {
    tripId: string;
    days: Day[];
    day: Day;
    index: number;
    notes: Note[];
    users: UserInfo[];
    onnav: (index: number) => void;
    onclose: () => void;
    /** Re-fetch the trip doc after a write. */
    onchanged: () => Promise<void>;
  } = $props();

  const stop = $derived(day.stops[index]!);
  let editing = $state(false);
  let busy = $state(false);
  let error = $state("");
  let confirmDelete = $state(false);
  let fTitle = $state("");
  let fStart = $state("");
  let fEnd = $state("");
  let fLabel = $state("");
  let fDay = $state("");
  let noteText = $state("");
  const myNotes = $derived(stopNotes(notes, stop.id));

  function startEdit() {
    fTitle = stop.title;
    fStart = stop.startTime ?? "";
    fEnd = stop.endTime ?? "";
    fLabel = stop.timeLabel ?? "";
    fDay = day.id;
    error = "";
    editing = true;
  }

  async function run(fn: () => Promise<void>): Promise<boolean> {
    busy = true;
    error = "";
    try {
      await fn();
      return true;
    } catch (e) {
      error = e instanceof Error ? e.message : "Errore di rete, riprova";
      return false;
    } finally {
      busy = false;
    }
  }

  async function save() {
    const patch: StopPatch = {};
    const title = fTitle.trim();
    if (!title) {
      error = "Il titolo non può essere vuoto";
      return;
    }
    const timeError = checkStopTimes(fStart, fEnd);
    if (timeError) {
      error = timeError;
      return;
    }
    if (title !== stop.title) patch.title = title;
    if ((fStart || null) !== stop.startTime) patch.startTime = fStart || null;
    if ((fEnd || null) !== stop.endTime) patch.endTime = fEnd || null;
    if ((fLabel.trim() || null) !== stop.timeLabel) patch.timeLabel = fLabel.trim() || null;
    const moving = fDay !== day.id;
    if (Object.keys(patch).length === 0 && !moving) {
      editing = false;
      return;
    }
    const stopId = stop.id;
    const ok = await run(async () => {
      try {
        if (Object.keys(patch).length > 0) await api.editStop(tripId, stopId, patch);
        if (moving) await api.setDayStops(tripId, fDay, moveToDayIds(days, fDay, stopId));
      } finally {
        // A partial success (edit saved, move failed) must still show up.
        await onchanged();
      }
    });
    if (ok) {
      editing = false;
      if (moving) onclose();
    }
  }

  async function remove() {
    const stopId = stop.id;
    const ok = await run(async () => {
      await api.deleteStop(tripId, stopId);
      await onchanged();
    });
    confirmDelete = false;
    if (ok) onclose();
  }

  async function addNote() {
    const body = noteText.trim();
    if (!body) return;
    const stopId = stop.id;
    const ok = await run(async () => {
      await api.addNote(tripId, stopId, body);
      await onchanged();
    });
    if (ok) noteText = "";
  }

  // -1 = "Vedi tutti"
  let sub = $state(0);
  let body: HTMLElement | undefined = $state();
  const shown = $derived(sub === -1 ? stop.places : stop.places.slice(sub, sub + 1));
  const meta = $derived([formatStopTime(stop), stop.badge].filter(Boolean).join(" · "));

  $effect(() => {
    stop.id;
    sub = 0;
    editing = false;
    error = "";
  });
  $effect(() => {
    shown;
    tick().then(() => {
      if (body) body.scrollTop = 0;
      hydrateImages(body ?? null);
    });
  });
  $effect(() => {
    document.body.classList.add("no-scroll");
    return () => document.body.classList.remove("no-scroll");
  });

  // If the opener is gone (stop deleted, card re-rendered) go back to this stop's card.
  let shownStopId = "";
  $effect(() => {
    shownStopId = stop.id;
  });
  function cardFor(): HTMLElement | null {
    if (!shownStopId) return null;
    const sel = `[data-stop-id="${CSS.escape(shownStopId)}"]`;
    return document.querySelector<HTMLElement>(`${sel} .stop-open`) ?? document.querySelector<HTMLElement>(sel);
  }

  // Arrow keys move between the place tabs (WAI-ARIA tabs pattern).
  function onTabKey(e: KeyboardEvent) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    const bar = e.currentTarget as HTMLElement;
    e.preventDefault();
    const ids = [...stop.places.map((_, i) => i), -1];
    const at = ids.indexOf(sub);
    sub = ids[(at + (e.key === "ArrowRight" ? 1 : ids.length - 1)) % ids.length]!;
    tick().then(() => bar.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  }

  function onKey(e: KeyboardEvent) {
    // The lightbox handles its own Escape first.
    if (e.key === "Escape" && !document.querySelector(".lightbox.open") && !document.querySelector(".confirm-backdrop")) onclose();
  }
</script>

<svelte:window onkeydown={onKey} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="modal-backdrop open" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" use:dialogFocus={{ fallback: cardFor }}>
    <div class="modal-head">
      <div class="modal-head-info">
        <div class="modal-time">{meta}</div>
        <h3 class="modal-title" id="sheet-title">{stop.title}</h3>
      </div>
      <button type="button" class="icon-close" aria-label="Chiudi scheda" onclick={onclose}>✕</button>
    </div>
    {#if stop.places.length > 1}
      <div class="subtab-bar" role="tablist" aria-label="Luoghi della tappa" tabindex="-1" onkeydown={onTabKey}>
        {#each stop.places as p, i (p.id)}
          <button type="button" role="tab" aria-selected={sub === i} tabindex={sub === i ? 0 : -1} class="subtab-btn" class:active={sub === i} onclick={() => (sub = i)}>{i + 1}. {p.name}</button>
        {/each}
        <button type="button" role="tab" aria-selected={sub === -1} tabindex={sub === -1 ? 0 : -1} class="subtab-btn" class:active={sub === -1} onclick={() => (sub = -1)}>Vedi tutti</button>
      </div>
    {/if}
    <div class="modal-body" bind:this={body}>
      {#if editing}
        <form class="edit-form" onsubmit={(e) => { e.preventDefault(); save(); }}>
          <label>Titolo<input type="text" bind:value={fTitle} maxlength="200" required /></label>
          <div class="edit-row">
            <label>Inizio<input type="time" bind:value={fStart} /></label>
            <label>Fine<input type="time" bind:value={fEnd} /></label>
          </div>
          <label>Etichetta orario<input type="text" bind:value={fLabel} maxlength="100" placeholder="es. Mattina" /></label>
          <label>
            Sposta in…
            <select bind:value={fDay}>
              {#each days as d (d.id)}<option value={d.id}>{d.id === day.id ? `${d.title} (attuale)` : d.title}</option>{/each}
            </select>
          </label>
          {#if error}<p class="form-error" role="alert">{error}</p>{/if}
          <div class="form-actions">
            <button type="submit" class="btn-primary" disabled={busy}>{busy ? "Salvataggio…" : "Salva"}</button>
            <button type="button" class="btn-ghost" disabled={busy} onclick={() => (editing = false)}>Annulla</button>
          </div>
        </form>
      {:else}
        <div class="sheet-tools">
          <button type="button" class="btn-ghost" onclick={startEdit}>Modifica</button>
          <button type="button" class="btn-ghost" onclick={() => (confirmDelete = true)}>Elimina tappa</button>
        </div>
      {/if}
      {#if stop.places.length === 0}
        {#if stop.summary}<div class="detail-box">{@html renderRichText(stop.summary)}</div>{:else}<p class="empty-note">Nessun dettaglio per questa tappa.</p>{/if}
      {/if}
      {#each shown as p (p.id)}
        <div class="place-block">
          {#if stop.places.length > 1}<h4>{p.name}</h4>{/if}
          <ImgFrame title={p.name} wiki={p.wiki} commons={p.commons} />
          {#if p.history}<div class="detail-box"><strong>Storia &amp; Contesto</strong>{@html renderRichText(p.history)}</div>{/if}
          {#if p.observe}<div class="detail-box"><strong>Cosa Osservare</strong>{@html renderRichText(p.observe)}</div>{/if}
          {#if p.curiosity}<div class="detail-box curiosity"><strong>Curiosità &amp; Aneddoti</strong>{@html renderRichText(p.curiosity)}</div>{/if}
          {#if p.tips}<div class="detail-box tip"><strong>Consigli Pratici</strong>{@html renderRichText(p.tips)}</div>{/if}
        </div>
      {/each}
      <section class="notes-section" aria-label="Note">
        <h4>Note</h4>
        {#each myNotes as n (n.id)}
          <div class="note-item">
            <div class="note-meta">{actorLabel(n.author, users)} · {formatWhen(n.createdAt)}</div>
            {@html renderRichText(n.body)}
          </div>
        {:else}
          <p class="empty-note" style="padding: 6px 0; text-align: left;">Nessuna nota.</p>
        {/each}
        <form class="notes-add" onsubmit={(e) => { e.preventDefault(); addNote(); }}>
          <textarea bind:value={noteText} maxlength="2000" placeholder="Scrivi una nota…" aria-label="Nuova nota"></textarea>
          {#if error && !editing}<p class="form-error" role="alert">{error}</p>{/if}
          <button type="submit" class="btn-primary" disabled={busy || !noteText.trim()}>Aggiungi nota</button>
        </form>
      </section>
    </div>
    <div class="modal-foot">
      <button type="button" class="modal-nav-btn" disabled={index === 0} onclick={() => onnav(index - 1)}>← Precedente</button>
      <button type="button" class="modal-nav-btn" disabled={index === day.stops.length - 1} onclick={() => onnav(index + 1)}>Successiva →</button>
    </div>
  </div>
</div>
{#if confirmDelete}
  <ConfirmDialog message={deleteMessage(stop.title)} confirmLabel="Elimina" {busy} onconfirm={remove} oncancel={() => (confirmDelete = false)} />
{/if}
