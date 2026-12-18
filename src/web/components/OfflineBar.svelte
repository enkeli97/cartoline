<script lang="ts">
  import { formatWhen } from "../lib/editing.js";
  import { offline, sync, volatile } from "../lib/offline.js";
  import { pendingText, refusalText } from "../lib/outbox.js";

  // What the user has to know about the connection: that the data is a saved copy and how old it
  // is, how much still has to be sent, and what the server refused for good.
  let { savedAt, waiting }: { savedAt: string; /** The page shows the saved copy and the server has not answered yet. */ waiting: boolean } = $props();
  const { entries, stalled } = sync;
  const pending = $derived($entries.filter((e) => e.refused === undefined).length);
  const refused = $derived($entries.filter((e) => e.refused !== undefined));
  // Online, entries leave within moments: they are worth a line only when a round left some behind.
  const showPending = $derived(pending > 0 && ($offline || $stalled));
  const atRisk = $derived($volatile && showPending);
</script>

{#if $offline || waiting || showPending}
  <div class="offline-bar" role="status">
    {#if $offline || waiting}<span>{$offline ? "offline" : "il server tarda a rispondere"} — dati del {formatWhen(savedAt)}</span>{/if}
    {#if showPending}<span class="pending">{pendingText(pending)}</span>{/if}
    {#if atRisk}<span>non riesco a salvarle su questo dispositivo: non chiudere l'app prima dell'invio</span>{/if}
  </div>
{/if}
{#each refused as e (e.key)}
  <div class="refused" role="alert">
    <div class="refused-text">
      <p>{refusalText(e)}</p>
      {#if e.kind === "note"}<p class="refused-note">{e.body}</p>{/if}
    </div>
    <button type="button" class="btn-ghost" onclick={() => sync.dismiss(e)}>Ho capito</button>
  </div>
{/each}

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
  .refused {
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
  .refused-text { flex: 1 1 220px; min-width: 0; overflow-wrap: anywhere; }
  .refused-text p { margin: 0; }
  .refused-note { margin-top: 4px; color: var(--ink); white-space: pre-wrap; user-select: text; }
</style>
