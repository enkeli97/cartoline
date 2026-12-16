<script lang="ts">
  import type { PhoneTab } from "../lib/navigation.js";
  import type { IconName } from "../lib/icons.js";
  import Icon from "./Icon.svelte";

  let {
    tabs,
    active,
    open = null,
    onpick,
  }: { tabs: PhoneTab[]; active: PhoneTab | null; open?: PhoneTab | null; onpick: (t: PhoneTab) => void } = $props();

  const META: Record<PhoneTab, { label: string; icon: IconName }> = {
    oggi: { label: "Oggi", icon: "sun" },
    giorni: { label: "Giorni", icon: "cal" },
    guida: { label: "Guida", icon: "book" },
    altro: { label: "Altro", icon: "more" },
  };
</script>

<nav class="tabbar" aria-label="Navigazione del viaggio" style:--tabs={tabs.length}>
  {#each tabs as t (t)}
    <button
      type="button"
      class="tab"
      class:on={t === active}
      aria-current={t === active ? (t === "oggi" ? "page" : "true") : undefined}
      aria-haspopup={t === "oggi" ? undefined : "dialog"}
      aria-expanded={t === "oggi" ? undefined : t === open}
      onclick={(e) => {
        // Safari does not focus a tapped button: focus it so the sheet can give focus back to it.
        e.currentTarget.focus();
        onpick(t);
      }}
    >
      <Icon name={META[t].icon} size={24} />
      <span>{META[t].label}</span>
    </button>
  {/each}
</nav>

<style>
  .tabbar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: var(--z-tabbar);
    display: grid;
    grid-template-columns: repeat(var(--tabs), minmax(0, 1fr));
    padding: 6px max(6px, var(--safe-right)) calc(6px + var(--safe-bottom)) max(6px, var(--safe-left));
    background: color-mix(in srgb, var(--card) 95%, transparent);
    -webkit-backdrop-filter: blur(10px);
    backdrop-filter: blur(10px);
    border-top: 1px solid var(--border);
  }
  .tab {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-height: 52px;
    border: 0;
    border-radius: var(--r-md);
    background: none;
    color: var(--muted);
    font-family: var(--font-sans);
    font-size: var(--fs-2xs);
    font-weight: 600;
    cursor: pointer;
    touch-action: manipulation;
  }
  .tab.on { color: var(--c-primary-deep); }
  .tab.on :global(.icon) { color: var(--c-accent); }
  .tab.on::before {
    content: "";
    position: absolute;
    top: -6px;
    width: 34px;
    height: 3px;
    border-radius: 3px;
    background: var(--c-accent);
  }
  @media (min-width: 1024px) {
    .tabbar { display: none; }
  }
</style>
