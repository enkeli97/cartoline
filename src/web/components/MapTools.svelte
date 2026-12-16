<script lang="ts">
  import Icon from "./Icon.svelte";
  import type { MapMode } from "../lib/day-map.js";

  // Icon buttons over the day map. Which ones show depends on the map mode:
  // panel  — Centra, Dove sono (top right, stacked)
  // compact — Dove sono, expand (bottom right, in a row); the collapsed map is static, so no Centra
  // full   — Centra, Dove sono (top right) and a labelled "Chiudi la mappa" (top left)
  let {
    mode,
    canCenter,
    oncenter,
    onlocate,
    onexpand,
    oncollapse,
  }: {
    mode: MapMode;
    canCenter: boolean;
    oncenter: () => void;
    onlocate: () => void;
    onexpand?: () => void;
    oncollapse?: () => void;
  } = $props();

  let closeBtn: HTMLButtonElement | undefined = $state();
  // Expanding moves focus into the full-screen map, on its close button.
  $effect(() => {
    if (mode === "full") closeBtn?.focus();
  });
</script>

{#if mode === "full" && oncollapse}
  <button type="button" class="map-close" bind:this={closeBtn} onclick={oncollapse}>
    <Icon name="close" size={18} /> Chiudi la mappa
  </button>
{/if}
<div class="map-tools" class:compact={mode === "compact"} role="toolbar" aria-label="Strumenti della mappa">
  {#if mode !== "compact" && canCenter}
    <button type="button" class="tool" aria-label="Centra la mappa sulla giornata" title="Centra" onclick={oncenter}><Icon name="center" /></button>
  {/if}
  <button type="button" class="tool" aria-label="Dove sono: mostra la mia posizione" title="Dove sono" onclick={onlocate}><Icon name="locate" /></button>
  {#if mode === "compact" && onexpand}
    <button type="button" class="tool" data-map-expand aria-label="Espandi la mappa" title="Espandi la mappa" onclick={onexpand}><Icon name="expand" /></button>
  {/if}
</div>

<style>
  .map-tools {
    position: absolute;
    top: calc(12px + var(--tools-top, 0px));
    right: max(12px, var(--tools-right, 0px));
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .map-tools.compact {
    top: auto;
    bottom: 24px; /* clear of the tile attribution */
    right: 10px;
    flex-direction: row;
  }
  .tool,
  .map-close {
    min-width: 44px;
    height: 44px;
    border-radius: var(--r-md);
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--c-primary-deep);
    box-shadow: var(--shadow-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    touch-action: manipulation;
  }
  .tool { width: 44px; padding: 0; }
  .tool:active, .map-close:active { transform: scale(0.96); }
  .map-close {
    position: absolute;
    top: calc(12px + var(--tools-top, 0px));
    left: max(12px, var(--tools-left, 0px));
    z-index: 5;
    gap: 6px;
    padding: 0 14px;
    border-radius: var(--r-pill);
    font-family: var(--font-sans);
    font-size: var(--fs-sm);
    font-weight: 600;
  }
</style>
