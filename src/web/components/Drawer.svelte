<script lang="ts">
  type Item = { id: string; label: string };
  type Group = { label: string; items: Item[] };
  let {
    open,
    title,
    groups,
    active,
    done,
    total,
    onselect,
    onclose,
  }: {
    open: boolean;
    title: string;
    groups: Group[];
    active: string;
    done: number;
    total: number;
    onselect: (id: string) => void;
    onclose: () => void;
  } = $props();
  const pct = $derived(total ? Math.round((done / total) * 100) : 0);
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="drawer-backdrop" class:open onclick={onclose}></div>
<aside class="drawer" class:open aria-label="Menu laterale" aria-hidden={!open} inert={!open}>
  <div class="drawer-header">
    <span class="drawer-title">{title}</span>
    <button type="button" class="icon-close" aria-label="Chiudi menu" onclick={onclose}>✕</button>
  </div>
  <div class="drawer-body">
    {#each groups as g (g.label)}
      <div class="drawer-label">{g.label}</div>
      {#each g.items as it (it.id)}
        <button type="button" class="drawer-item" class:active={it.id === active} onclick={() => onselect(it.id)}>
          <span>{it.label}</span>
        </button>
      {/each}
    {/each}
  </div>
  <div class="drawer-footer">
    <div class="progress-wrap" style="color: var(--c-primary-deep);">
      <span>{done} / {total} tappe</span>
      <div class="progress-track" style="background: var(--border);"><div class="progress-fill" style:width="{pct}%"></div></div>
    </div>
  </div>
</aside>
