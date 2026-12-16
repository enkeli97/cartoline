<script lang="ts">
  import MotifIcon from "./MotifIcon.svelte";
  type Item = { id: string; label: string };
  let {
    brand,
    motif,
    days,
    guide,
    active,
    menuOpen,
    onselect,
    onmenu,
    onhome,
  }: {
    brand: string;
    motif: string | undefined;
    days: Item[];
    guide: Item[];
    active: string;
    menuOpen: boolean;
    onselect: (id: string) => void;
    onmenu: () => void;
    onhome: () => void;
  } = $props();
  let ddOpen = $state(false);
</script>

<svelte:window onclick={() => (ddOpen = false)} />

<header class="navbar">
  <div class="nav-inner">
    <button type="button" class="brand" aria-label={`${brand} · torna a tutti i viaggi`} title="Tutti i viaggi" onclick={onhome}>
      <span class="brand-dot" aria-hidden="true"><MotifIcon name={motif} size="18" strokeWidth={2} /></span>
      <span>{brand}</span>
    </button>

    <nav class="desktop-nav" aria-label="Navigazione principale">
      {#if days.length}
        <div class="dropdown" class:open={ddOpen}>
          <button
            type="button"
            class="dropdown-trigger"
            aria-expanded={ddOpen}
            onclick={(e) => {
              e.stopPropagation();
              ddOpen = !ddOpen;
            }}>Itinerario ▾</button>
          <div class="dropdown-menu">
            {#each days as d (d.id)}
              <button type="button" class="dropdown-item" class:active={d.id === active} onclick={() => onselect(d.id)}>
                <span>{d.label}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
      {#each guide as g (g.id)}
        <button type="button" class="nav-link" class:active={g.id === active} onclick={() => onselect(g.id)}>{g.label}</button>
      {/each}
    </nav>

    <button type="button" class="menu-btn" class:open={menuOpen} aria-label={menuOpen ? "Chiudi menu" : "Apri menu"} aria-expanded={menuOpen} onclick={onmenu}>
      <span class="hamburger"><span></span><span></span><span></span></span>
      <span>Menu</span>
    </button>
  </div>
</header>
