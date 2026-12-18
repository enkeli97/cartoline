<script lang="ts">
  import { onMount } from "svelte";
  import { dialogFocus } from "../lib/focus.js";
  import { GUIDE_SECTIONS, TRIP_SECTIONS, type DayEntry } from "../lib/navigation.js";
  import { NAV_ICONS } from "../lib/icons.js";
  import Icon from "./Icon.svelte";
  import BrandMark from "./BrandMark.svelte";

  let {
    kind,
    days,
    section,
    onselect,
    onhome,
    onclose,
  }: {
    kind: "giorni" | "guida" | "altro";
    days: DayEntry[];
    section: string;
    onselect: (id: string) => void;
    onhome: () => void;
    onclose: () => void;
  } = $props();

  const TITLES = { giorni: "Giorni", guida: "Guida", altro: "Altro" } as const;
  const titleId = `navsheet-${Math.random().toString(36).slice(2, 8)}`;

  // The page behind must not scroll while the sheet is open.
  onMount(() => {
    document.body.classList.add("no-scroll");
    return () => document.body.classList.remove("no-scroll");
  });

  // Keep the current day in view when a long day list opens.
  let list: HTMLElement | undefined = $state();
  onMount(() => {
    list?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  });
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onclose()} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="ns-backdrop" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="ns-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} use:dialogFocus={{ initial: ".ns-close" }}>
    <div class="ns-grab" aria-hidden="true"></div>
    <div class="ns-head">
      <h2 id={titleId}>{TITLES[kind]}</h2>
      <button type="button" class="ns-close" aria-label="Chiudi" onclick={onclose}><Icon name="close" /></button>
    </div>
    <ul class="ns-list" bind:this={list}>
      {#if kind === "giorni"}
        {#each days as d (d.id)}
          <li>
            <button type="button" class="ns-item" aria-current={d.id === section ? "page" : undefined} onclick={() => onselect(d.id)}>
              <small>{d.short}</small><span>{d.title}</span>
            </button>
          </li>
        {:else}
          <li class="ns-empty">Nessun giorno nel piano.</li>
        {/each}
      {:else}
        {#each kind === "guida" ? GUIDE_SECTIONS : TRIP_SECTIONS as it (it.id)}
          <li>
            <button type="button" class="ns-item" aria-current={it.id === section ? "page" : undefined} onclick={() => onselect(it.id)}>
              <Icon name={NAV_ICONS[it.id] ?? "info"} /><span>{it.label}</span>
            </button>
          </li>
        {/each}
        {#if kind === "altro"}
          <li>
            <button type="button" class="ns-item" onclick={onhome}><span class="ns-mark"><BrandMark size={24} /></span><span>Tutti i viaggi</span></button>
          </li>
        {/if}
      {/if}
    </ul>
  </div>
</div>

<style>
  .ns-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-sheet);
    display: flex;
    align-items: flex-end;
    background: color-mix(in srgb, var(--c-primary-deep) 50%, transparent);
  }
  .ns-sheet {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-height: 85dvh;
    padding: 8px 0 var(--safe-bottom);
    background: var(--card);
    border-radius: var(--r-xl) var(--r-xl) 0 0;
    box-shadow: var(--shadow-lg);
    animation: ns-up 0.22s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .ns-sheet:focus { outline: none; }
  @keyframes ns-up { from { transform: translateY(40px); opacity: 0.4; } to { transform: none; opacity: 1; } }
  @media (min-width: 768px) {
    .ns-sheet { max-width: 560px; margin: 0 auto; }
  }
  .ns-grab {
    flex: none;
    width: 42px;
    height: 5px;
    margin: 0 auto 4px;
    border-radius: 5px;
    background: var(--border);
  }
  .ns-head {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 2px max(10px, var(--safe-right)) 8px max(20px, var(--safe-left));
  }
  .ns-head h2 {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--fs-xl);
    color: var(--c-primary-deep);
  }
  .ns-close {
    width: 44px;
    height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--border);
    border-radius: var(--r-md);
    background: var(--card);
    color: var(--c-primary-deep);
    cursor: pointer;
  }
  .ns-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    list-style: none;
    margin: 0;
    padding: 0 0 8px;
  }
  .ns-item {
    display: flex;
    align-items: center;
    gap: 14px;
    width: 100%;
    min-height: 54px;
    padding: 6px max(20px, var(--safe-right)) 6px max(20px, var(--safe-left));
    border: 0;
    border-top: 1px solid var(--border);
    background: none;
    color: var(--ink);
    font-family: var(--font-sans);
    font-size: var(--fs-md);
    text-align: left;
    cursor: pointer;
    touch-action: manipulation;
  }
  .ns-item small {
    flex: none;
    width: 52px;
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    color: var(--muted);
  }
  .ns-item :global(.icon) { color: var(--c-primary); }
  /* The 24 px logo takes the room of a 20 px icon, so the labels stay aligned. */
  .ns-mark {
    display: flex;
    flex: none;
    margin: 0 -2px;
  }
  .ns-item[aria-current="page"] {
    background: var(--c-primary-soft);
    color: var(--c-primary-deep);
    font-weight: 700;
  }
  .ns-empty {
    padding: 16px 20px;
    color: var(--muted);
    border-top: 1px solid var(--border);
  }
</style>
