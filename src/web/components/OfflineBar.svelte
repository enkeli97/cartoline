<script lang="ts">
  import ConfirmDialog from "./ConfirmDialog.svelte";
  import { formatWhen } from "../lib/editing.js";
  import { offline, sync, volatile } from "../lib/offline.js";
  import { discardText, pendingText, refusalText, waitingText, whoseText, type OutboxEntry } from "../lib/outbox.js";

  // What the user has to know about the connection: that the data is a saved copy and how old it
  // is, how much still has to be sent, and what the server refused for good.
  let { savedAt, waiting, failed }: {
    savedAt: string;
    /** The page shows the saved copy and the server has not answered yet. */
    waiting: boolean;
    /** The last read failed: what the page shows may be old. */
    failed: boolean;
  } = $props();
  const why = $derived($offline ? "offline" : failed ? "aggiornamento non riuscito" : waiting ? "il server tarda a rispondere" : "");
  const { entries, others, stalled, user } = sync;
  const pending = $derived($entries.filter((e) => e.refused === undefined).length);
  const refused = $derived([...$entries, ...$others].filter((e) => e.refused !== undefined));
  // The refused note of somebody else that is about to be removed.
  let discarding = $state.raw(null as OutboxEntry | null);
  function discard() {
    if (discarding) void sync.dismiss(discarding);
    discarding = null;
  }
  // Online, entries leave within moments: they are worth a line only when a round left some behind.
  const showPending = $derived(pending > 0 && ($offline || $stalled));
  // Entries of another login: the app asks about the ones it cannot be sure of, and tells about the rest.
  const asked = $derived($others.filter((e) => e.refused === undefined && e.unconfirmed));
  const waiters = $derived($others.filter((e) => e.refused === undefined && !e.unconfirmed));
  const waitingFor = $derived([...new Set(waiters.map((e) => e.userId))].map((id) => waiters.filter((e) => e.userId === id)));
  const atRisk = $derived($volatile && showPending);
</script>

{#if why || showPending}
  <div class="offline-bar" role="status">
    {#if why}<span>{why} — dati del {formatWhen(savedAt)}</span>{/if}
    {#if showPending}<span class="pending">{pendingText(pending)}</span>{/if}
    {#if atRisk}<span>non riesco a salvarle su questo dispositivo: non chiudere l'app prima dell'invio</span>{/if}
  </div>
{/if}
{#each asked as e (e.key)}
  <div class="asked" role="group" aria-label={whoseText(e)}>
    <div class="refused-text">
      <p>{whoseText(e)}</p>
      {#if e.kind === "note"}<p class="refused-note">{e.body}</p>{/if}
    </div>
    <button type="button" class="btn-ghost" onclick={() => sync.claim(e)}>{$user?.name}</button>
    <button type="button" class="btn-ghost" onclick={() => sync.leave(e)}>{e.userName}</button>
  </div>
{/each}
{#each waitingFor as list (list[0]!.userId)}
  <p class="waiting" role="status">{waitingText(list)}</p>
{/each}
{#each refused as e (e.key)}
  <div class="refused" role="alert">
    <div class="refused-text">
      <p>{refusalText(e, e.userId !== $user?.id)}</p>
      {#if e.kind === "note"}<p class="refused-note">{e.body}</p>{/if}
    </div>
    {#if e.kind === "note" && e.userId !== $user?.id}
      <button type="button" class="btn-danger" onclick={() => (discarding = e)}>Elimina</button>
    {:else}
      <button type="button" class="btn-ghost" onclick={() => sync.dismiss(e)}>Ho capito</button>
    {/if}
  </div>
{/each}
{#if discarding}
  <ConfirmDialog message={discardText(discarding)} confirmLabel="Elimina" onconfirm={discard} oncancel={() => (discarding = null)} />
{/if}

<style>
  /* Stays in view under the phone's top bar, and at the top of the column on the desktop. */
  .offline-bar {
    position: sticky;
    top: calc(var(--safe-top) + 6px);
    z-index: 20;
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    margin: 0 0 14px;
    padding: 8px 12px;
    border-radius: var(--r-sm);
    border: 1px solid var(--border);
    background: var(--ink);
    color: #fff;
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    box-shadow: var(--shadow-sm);
  }
  @media (max-width: 1023.98px) {
    :global(.trip-shell) .offline-bar { top: calc(var(--topbar-h) + var(--safe-top) + 6px); }
  }
  .pending { opacity: 0.85; }
  .refused, .asked {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px 12px;
    margin: 0 0 14px;
    padding: 12px 14px;
    border-radius: var(--r-sm);
    border: 1px solid var(--brick);
    background: var(--brick-soft);
    color: var(--brick);
    font-size: var(--fs-sm);
  }
  .asked { border-color: var(--border); background: var(--card); color: var(--ink); }
  .waiting { margin: 0 0 14px; color: var(--muted); font-size: var(--fs-sm); }
  .refused-text { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
  .refused-text p { margin: 0; }
  .refused-note { margin-top: 4px; color: var(--ink); white-space: pre-wrap; user-select: text; }
</style>
