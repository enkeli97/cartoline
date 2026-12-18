<script lang="ts">
  import { api, ApiError, type RevisionInfo } from "../lib/api.js";
  import { offline } from "../lib/offline.js";
  import { actorLabel, formatWhen, isRestorable, restoreMessage, type UserInfo } from "../lib/editing.js";
  import ConfirmDialog from "../components/ConfirmDialog.svelte";

  let { tripId, users, version, onchanged }: { tripId: string; users: UserInfo[]; version: number; onchanged: () => Promise<void> } = $props();

  let revs = $state(null as RevisionInfo[] | null);
  // Loading the list and restoring fail separately: only a load error offers "Riprova".
  let loadError = $state("");
  let restoreError = $state("");
  let loading = $state(false);
  let pending = $state(null as RevisionInfo | null);
  let busy = $state(false);

  // fetch() itself fails with an English TypeError: only server messages are shown as they are.
  const message = (e: unknown) => (e instanceof ApiError ? e.message : "Errore di rete, riprova");

  async function load() {
    loading = true;
    try {
      revs = await api.revisions(tripId);
      loadError = "";
    } catch (e) {
      console.error("revisions load failed", e);
      // The "Riprova" button sits next to it, so a network failure needs no "riprova" of its own.
      loadError = e instanceof ApiError ? e.message : "Controlla la connessione.";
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
    try {
      await api.restore(tripId, id);
      await onchanged();
      restoreError = "";
    } catch (e) {
      console.error("restore failed", e);
      restoreError = message(e);
    } finally {
      busy = false;
      pending = null;
    }
  }
</script>

<div class="history readable">
  <div class="section-head phone-sr">
    <div class="section-kicker">Viaggio</div>
    <h2>Modifiche al piano</h2>
    <p>Ogni cambiamento al piano, dal più recente. Spunte e note non sono incluse. Ripristina riporta il piano com'era prima della modifica.</p>
  </div>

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
        <span class="history-no">#{r.id}</span>
        <div class="history-main">
          <div class="history-summary">{r.summary}</div>
          <div class="history-meta">{actorLabel(r.actor, users)} · {formatWhen(r.createdAt)}</div>
        </div>
        {#if isRestorable(revs, r)}
          <button type="button" class="btn-ghost" disabled={$offline} onclick={() => (pending = r)}>Ripristina</button>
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
    flex: 0 0 auto;
    min-width: 2.6em;
    font-family: var(--font-mono);
    font-size: var(--fs-sm);
    font-weight: 600;
    color: var(--c-primary);
  }
  .history-main { flex: 1; min-width: 0; }
  .history-summary { font-weight: 600; overflow-wrap: anywhere; }
  .history-meta { font-family: var(--font-mono); font-size: var(--fs-2xs); color: var(--muted); margin-top: 2px; }
  .history-item .btn-ghost { flex: 0 0 auto; }
  @media (min-width: 768px) {
    .history-item { gap: 16px; padding: 12px 16px; }
    .history-no { min-width: 3.4em; font-size: var(--fs-md); }
  }
</style>
