<script lang="ts">
  import { api, errorMessage, type RevisionInfo } from "../lib/api.js";
  import { holdReload } from "../lib/app-update.js";
  import { offline } from "../lib/offline.js";
  import { actorLabel, formatWhen, isRestorable, restoreMessage, type UserInfo } from "../lib/editing.js";
  import SectionHead from "../components/SectionHead.svelte";
  import Icon from "../components/Icon.svelte";
  import ConfirmDialog from "../components/ConfirmDialog.svelte";

  let { tripId, users, version, onchanged }: { tripId: string; users: UserInfo[]; version: number; onchanged: () => Promise<void> } = $props();

  let revs = $state(null as RevisionInfo[] | null);
  // Loading the list and restoring fail separately: only a load error offers "Riprova".
  let loadError = $state("");
  let restoreError = $state("");
  let loading = $state(false);
  let pending = $state(null as RevisionInfo | null);
  let busy = $state(false);

  async function load() {
    loading = true;
    try {
      revs = await api.revisions(tripId);
      loadError = "";
    } catch (e) {
      console.error("revisions load failed", e);
      // The "Riprova" button sits next to it, so a network failure needs no "riprova" of its own.
      loadError = errorMessage(e, "Controlla la connessione.");
    } finally {
      loading = false;
    }
  }
  // Reload the list whenever the shell refreshed the trip doc.
  $effect(() => {
    version;
    load();
  });

  async function restore() {
    if (!pending) return;
    const id = pending.id;
    busy = true;
    const release = holdReload(); // the write goes on if the page goes away
    try {
      await api.restore(tripId, id);
      await onchanged();
      restoreError = "";
    } catch (e) {
      console.error("restore failed", e);
      restoreError = errorMessage(e);
    } finally {
      release();
      busy = false;
      pending = null;
    }
  }
</script>

<div class="history readable">
  <SectionHead
    kicker="Viaggio"
    title="Modifiche al piano"
    intro="Ogni cambiamento al piano, dal più recente. Spunte e note non sono incluse. Ripristina riporta il piano com'era prima della modifica."
    inTopBar
  />

  {#if $offline}
    <p class="empty-note" role="status">Sei offline: {revs ? "per ripristinare una modifica" : "per vedere le modifiche"} serve la connessione.</p>
  {:else if loadError}
    <div class="load-error" role="alert">
      <span>Non riesco a caricare le modifiche. {loadError}</span>
      <button type="button" class="btn-ghost" disabled={loading} onclick={load}>Riprova</button>
    </div>
  {/if}
  {#if restoreError}<p class="form-error restore-error" role="alert">{restoreError}</p>{/if}
  {#if !revs && !loadError && !$offline}
    <p class="empty-note">Caricamento…</p>
  {:else if revs}
    {#each revs as r (r.id)}
      <div class="history-item">
        <div class="history-main">
          <span class="history-no">#{r.id}</span>
          <span class="history-summary">{r.summary}</span>
          <div class="history-meta">{actorLabel(r.actor, users)} · {formatWhen(r.createdAt)}</div>
        </div>
        {#if isRestorable(revs, r)}
          <button type="button" class="btn-ghost" disabled={$offline} onclick={() => (pending = r)}><Icon name="undo" size={18} />Ripristina</button>
        {/if}
      </div>
    {:else}
      <p class="empty-note">Nessuna modifica ancora: qui comparirà ogni cambio al piano, con la possibilità di annullarlo.</p>
    {/each}
  {/if}
</div>

{#if pending}
  <ConfirmDialog message={restoreMessage(pending.summary)} confirmLabel="Sì, ripristina" busy={busy || $offline} onconfirm={restore} oncancel={() => (pending = null)} />
{/if}

<style>
  .load-error {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px 12px;
    margin-bottom: 14px;
    padding: 12px 14px;
    background: var(--brick-soft);
    border: 1px solid var(--brick);
    border-radius: var(--r-sm);
    color: var(--brick);
    font-size: var(--fs-sm);
  }
  .load-error span { flex: 1 1 220px; }
  .restore-error { margin-bottom: 12px; }
  .history-item {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 8px;
    padding: 10px 12px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .history-no {
    margin-right: 4px;
    font-family: var(--font-mono);
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--c-primary);
  }
  .history-main { flex: 1; min-width: 0; }
  .history-summary { font-weight: 600; overflow-wrap: anywhere; }
  .history-meta { font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--muted); margin-top: 2px; }
  .history-item .btn-ghost { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 8px; }
  @media (min-width: 768px) {
    .history-item { gap: 16px; padding: 12px 16px; }
    /* The number gets its own column; on the phone it opens the summary line. */
    .history-main { display: grid; grid-template-columns: 3.4em minmax(0, 1fr); column-gap: 16px; align-items: center; }
    .history-no { grid-row: span 2; margin: 0; font-size: var(--fs-md); }
  }
</style>
