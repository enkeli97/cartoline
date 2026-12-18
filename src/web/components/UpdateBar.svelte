<script lang="ts">
  import { applyUpdate, reloadHeld, updateReady } from "../lib/app-update.js";
  import { reloadLosesEntries } from "../lib/offline.js";

  let blocked = $state(false);
  $effect(() => {
    if (!$reloadHeld) blocked = false;
  });
  const text = $derived.by(() => {
    if (!blocked) return "È pronta una nuova versione.";
    return $reloadLosesEntries ? "Aggiornando ora perderesti modifiche non ancora inviate." : "Prima salva o chiudi quello che stai scrivendo.";
  });
</script>

{#if $updateReady}
  <div class="update-bar" role="status">
    <span>{text}</span>
    <button type="button" onclick={() => (blocked = !applyUpdate())}>Aggiorna</button>
  </div>
{/if}

<style>
  .update-bar {
    position: fixed;
    left: 50%;
    transform: translateX(-50%);
    /* Above the phone's tab bar. */
    bottom: calc(var(--tabbar-h) + var(--safe-bottom) + 12px);
    z-index: var(--z-topbar);
    display: flex;
    align-items: center;
    gap: 8px;
    width: max-content;
    max-width: calc(100vw - 28px);
    padding: 4px 4px 4px 16px;
    border-radius: var(--r-md);
    background: var(--ink);
    color: #fff;
    font-size: var(--fs-sm);
    box-shadow: var(--shadow-md);
  }
  @media (min-width: 1024px) {
    .update-bar { bottom: 20px; }
  }
  button {
    flex: none;
    min-height: 44px;
    padding: 0 14px;
    border: 0;
    border-radius: var(--r-pill);
    background: #fff;
    color: var(--ink);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
</style>
