<script lang="ts">
  import { api, type RevisionInfo } from "../lib/api.js";
  import { actorLabel, formatWhen, isRestorable, restoreMessage, type UserInfo } from "../lib/editing.js";
  import ConfirmDialog from "../components/ConfirmDialog.svelte";

  let { tripId, users, version, onchanged }: { tripId: string; users: UserInfo[]; version: number; onchanged: () => Promise<void> } = $props();

  let revs = $state(null as RevisionInfo[] | null);
  let error = $state("");
  let pending = $state(null as RevisionInfo | null);
  let busy = $state(false);

  async function load() {
    try {
      revs = await api.revisions(tripId);
      error = "";
    } catch (e) {
      error = e instanceof Error ? e.message : "Errore di rete, riprova";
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
      error = "";
    } catch (e) {
      error = e instanceof Error ? e.message : "Errore di rete, riprova";
    } finally {
      busy = false;
      pending = null;
    }
  }
</script>

<div class="section-head">
  <div class="section-kicker">Piano condiviso</div>
  <h2>Storico modifiche</h2>
  <p>Ogni modifica al piano può essere annullata. Spunte e note non vengono toccate.</p>
</div>

{#if error}<p class="form-error" role="alert">{error}</p>{/if}
{#if !revs && !error}
  <p class="empty-note">Caricamento…</p>
{:else if revs}
  {#each revs as r (r.id)}
    <div class="history-item">
      <div class="history-main">
        <div class="history-summary">{r.summary}</div>
        <div class="history-meta">{actorLabel(r.actor, users)} · {formatWhen(r.createdAt)}</div>
      </div>
      {#if isRestorable(revs, r)}
        <button type="button" class="btn-ghost" onclick={() => (pending = r)}>Ripristina</button>
      {/if}
    </div>
  {:else}
    <p class="empty-note">Nessuna modifica ancora: qui comparirà ogni cambio al piano, con la possibilità di annullarlo.</p>
  {/each}
{/if}

{#if pending}
  <ConfirmDialog message={restoreMessage(pending.summary)} confirmLabel="Sì, ripristina" {busy} onconfirm={restore} oncancel={() => (pending = null)} />
{/if}
