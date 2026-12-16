<script lang="ts">
  import type { TripDoc } from "../../shared/trip.js";
  import { GUIDE_SECTIONS, TRIP_SECTIONS, dayEntries, tripDatesLine } from "../lib/navigation.js";
  import { localISODate } from "../lib/home.js";
  import Icon from "./Icon.svelte";

  let {
    trip,
    section,
    done,
    total,
    onselect,
    onhome,
  }: {
    trip: TripDoc;
    section: string;
    done: number;
    total: number;
    onselect: (id: string) => void;
    onhome: () => void;
  } = $props();

  const days = $derived(dayEntries(trip.days));
  const dates = $derived(tripDatesLine(trip, localISODate()));
  const pct = $derived(total ? Math.round((done / total) * 100) : 0);
  const groups = $derived([
    { title: "Guida", items: GUIDE_SECTIONS },
    { title: "Viaggio", items: TRIP_SECTIONS },
  ]);

  // Keep the active entry visible in a long day list: scroll only the nav, never the page.
  let nav: HTMLElement | undefined = $state();
  $effect(() => {
    section;
    const el = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !el) return;
    const top = el.offsetTop - nav.offsetTop;
    if (top < nav.scrollTop || top + el.offsetHeight > nav.scrollTop + nav.clientHeight) {
      nav.scrollTop = Math.max(0, top - nav.clientHeight / 3);
    }
  });
</script>

<aside class="sidebar" aria-label="Navigazione del viaggio">
  <div class="sb-head">
    <div class="sb-stripe" aria-hidden="true"></div>
    <p class="sb-title">{trip.title}</p>
    <p class="sb-dates">{dates}</p>
    <div class="sb-progress" role="progressbar" aria-label="Tappe fatte" aria-valuemin="0" aria-valuemax={total} aria-valuenow={done}>
      <div class="sb-progress-fill" style:width="{pct}%"></div>
    </div>
    <p class="sb-count">{done} di {total} tappe fatte</p>
  </div>

  <nav class="sb-nav" bind:this={nav}>
    {#if days.length}
      <h2 class="sb-group">Giorni</h2>
      <ul>
        {#each days as d (d.id)}
          <li>
            <button type="button" class="sb-item" aria-current={d.id === section ? "page" : undefined} onclick={() => onselect(d.id)}>
              <small>{d.short}</small><span>{d.title}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    {#each groups as g (g.title)}
      <h2 class="sb-group">{g.title}</h2>
      <ul>
        {#each g.items as it (it.id)}
          <li>
            <button type="button" class="sb-item" aria-current={it.id === section ? "page" : undefined} onclick={() => onselect(it.id)}>
              <span>{it.label}</span>
            </button>
          </li>
        {/each}
      </ul>
    {/each}
  </nav>

  <div class="sb-foot">
    <button type="button" class="sb-home" onclick={onhome}><Icon name="left" size={16} /> Tutti i viaggi</button>
  </div>
</aside>

<style>
  .sidebar {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--card);
    border-right: 1px solid var(--border);
  }
  .sb-head {
    position: relative;
    flex: none;
    padding: 24px 20px 16px;
    border-bottom: 1px solid var(--border);
  }
  .sb-stripe {
    position: absolute;
    inset: 0 0 auto;
    height: 5px;
    background: var(--stripe);
  }
  .sb-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--fs-xl);
    font-weight: 700;
    line-height: 1.15;
    color: var(--c-primary-deep);
    overflow-wrap: anywhere;
  }
  .sb-dates {
    margin: 4px 0 12px;
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
  }
  .sb-progress {
    height: 6px;
    border-radius: var(--r-pill);
    background: var(--border);
    overflow: hidden;
  }
  .sb-progress-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--c-primary), var(--c-accent-bright));
    transition: width 0.3s ease;
  }
  .sb-count {
    margin: 6px 0 0;
    font-size: var(--fs-sm);
    color: var(--muted);
  }
  .sb-nav {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: 6px 12px 12px;
  }
  .sb-nav ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .sb-group {
    margin: 0;
    padding: 14px 10px 4px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--c-accent-ink);
  }
  .sb-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    min-height: 44px;
    padding: 6px 10px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: var(--fs-md);
    line-height: 1.25;
    text-align: left;
    cursor: pointer;
  }
  .sb-item small {
    flex: none;
    width: 48px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    color: var(--muted);
  }
  .sb-item:hover {
    background: var(--c-primary-soft);
    color: var(--c-primary-deep);
  }
  .sb-item[aria-current="page"] {
    background: var(--c-primary);
    color: var(--c-on-primary);
    font-weight: 600;
  }
  .sb-item[aria-current="page"] small {
    color: inherit;
    opacity: 0.8;
  }
  .sb-foot {
    flex: none;
    padding: 8px 12px calc(8px + var(--safe-bottom));
    border-top: 1px solid var(--border);
  }
  .sb-home {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 44px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--r-sm);
    background: none;
    color: var(--c-primary-deep);
    font-family: var(--font-sans);
    font-size: var(--fs-md);
    font-weight: 600;
    cursor: pointer;
  }
  .sb-home:hover { background: var(--c-primary-soft); }
</style>
