<script lang="ts">
  import { showFilters } from "../lib/guide.js";

  // `cats` includes «Tutti» first (see categories()); the row is hidden when there is only one real category.
  let { cats, value, onpick, label }: { cats: string[]; value: string; onpick: (c: string) => void; label: string } =
    $props();
</script>

{#if showFilters(cats)}
  <div class="filter-row" role="group" aria-label={label}>
    {#each cats as c (c)}
      <button type="button" class="chip" aria-pressed={value === c} onclick={() => onpick(c)}>{c}</button>
    {/each}
  </div>
{/if}

<style>
  /* Phone: one line that scrolls sideways, edge to edge. Tablet and desktop: the chips wrap. */
  .filter-row {
    display: flex;
    gap: 8px;
    margin: 0 calc(var(--content-px, 14px) * -1) 16px;
    padding: 0 var(--content-px, 14px) 2px;
    overflow-x: auto;
    scrollbar-width: none;
    overscroll-behavior-x: contain;
  }
  .filter-row::-webkit-scrollbar { display: none; }
  @media (min-width: 768px) {
    .filter-row { flex-wrap: wrap; overflow: visible; margin: 0 0 18px; padding: 0; }
  }
  .chip {
    flex: 0 0 auto;
    min-height: 44px;
    padding: 0 14px;
    border-radius: var(--r-pill);
    border: 1.5px solid var(--border);
    background: var(--card);
    color: var(--c-primary-deep);
    font-family: var(--font-sans);
    font-size: var(--fs-sm);
    font-weight: 600;
    white-space: nowrap;
    cursor: pointer;
    touch-action: manipulation;
  }
  .chip:active { transform: scale(0.97); }
  .chip[aria-pressed="true"] {
    background: var(--c-primary-deep);
    border-color: var(--c-primary-deep);
    color: #fff;
  }
</style>
