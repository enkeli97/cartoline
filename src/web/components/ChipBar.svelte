<script lang="ts">
  type Item = { id: string; label: string };
  let { items, active, onselect }: { items: Item[]; active: string; onselect: (id: string) => void } = $props();

  // Keep the active chip visible: scroll only the chip row, never the page.
  let scroller: HTMLElement | undefined = $state();
  $effect(() => {
    active;
    items;
    const el = scroller?.querySelector<HTMLElement>(".nav-chip.active");
    if (!scroller || !el) return;
    const target = el.offsetLeft - (scroller.clientWidth - el.offsetWidth) / 2;
    scroller.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
  });
</script>

<nav class="chip-bar" aria-label="Giorni e sezioni">
  <div class="chip-scroll" bind:this={scroller}>
    {#each items as it (it.id)}
      <button type="button" class="nav-chip" class:active={it.id === active} aria-current={it.id === active ? "page" : undefined} onclick={() => onselect(it.id)}>{it.label}</button>
    {/each}
  </div>
</nav>
