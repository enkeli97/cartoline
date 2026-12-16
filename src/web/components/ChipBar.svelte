<script lang="ts">
  type Item = { id: string; label: string };
  let { items, active, onselect }: { items: Item[]; active: string; onselect: (id: string) => void } = $props();
</script>

<div class="chip-bar">
  <div class="chip-scroll">
    {#each items as it (it.id)}
      <button type="button" class="nav-chip" class:active={it.id === active} onclick={() => onselect(it.id)}>{it.label}</button>
    {/each}
  </div>
</div>
