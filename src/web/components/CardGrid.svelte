<script lang="ts">
  import type { Snippet } from "svelte";
  let { children }: { children: Snippet } = $props();
</script>

<div class="card-grid">{@render children()}</div>

<style>
  /* Guide cards: 1 column on the phone, 2 on the tablet, 3 on the desktop, 4 on wide screens. */
  .card-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 14px;
  }
  @media (min-width: 768px) {
    .card-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (min-width: 1024px) {
    .card-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
  }
  @media (min-width: 1360px) {
    .card-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  }
</style>
