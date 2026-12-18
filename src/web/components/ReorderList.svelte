<script lang="ts" module>
  import { setAriaStrings } from "svelte-dnd-action";
  import { REORDER_ARIA } from "../lib/reorder.js";

  setAriaStrings(REORDER_ARIA);
</script>

<script lang="ts">
  import { tick } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { dragHandle, dragHandleZone, SOURCES, TRIGGERS, type DndEvent } from "svelte-dnd-action";
  import Icon from "./Icon.svelte";

  // Light rows instead of the cards (images are too heavy to drag). Only the handle starts a drag
  // and only the handle blocks the touch, so a finger on the rest of the row scrolls the page.

  type Item = { id: string; title: string };
  type DragEvent = CustomEvent<DndEvent<Item>>;
  let {
    items,
    onconsider,
    onfinalize,
  }: {
    items: Item[];
    onconsider: (e: DragEvent) => void;
    onfinalize: (e: DragEvent) => void;
  } = $props();

  const desktop = new MediaQuery("min-width: 1024px");
  let list: HTMLElement | undefined = $state();

  function consider(e: DragEvent) {
    onconsider(e);
    const { source, trigger, id } = e.detail.info;
    if (source !== SOURCES.KEYBOARD || trigger !== TRIGGERS.DRAG_STOPPED) return;
    // The library drops the focus at the end of a keyboard drag: back to the handle, unless the
    // drag ended because the focus went elsewhere.
    tick().then(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      list?.querySelector<HTMLElement>(`[data-stop-id="${CSS.escape(id)}"] .drag-handle`)?.focus();
    });
  }

  /** The row in the air shows the number of the place it would take. */
  function renumber(el?: HTMLElement, _item?: unknown, index?: number) {
    const num = el?.querySelector(".stop-num");
    if (num && index !== undefined) num.textContent = String(index + 1);
  }
</script>

<p class="reorder-hint">
  {desktop.current ? "Trascina le maniglie per cambiare l'ordine. Il salvataggio è automatico." : "Trascina la maniglia per spostare."}
</p>
<div
  class="reorder-list"
  aria-label="Tappe del giorno"
  bind:this={list}
  use:dragHandleZone={{ items, flipDurationMs: 150, dropTargetStyle: {}, zoneTabIndex: -1, transformDraggedElement: renumber }}
  onconsider={consider}
  {onfinalize}
>
  {#each items as o, i (o.id)}
    <div class="reorder-item" data-stop-id={o.id} aria-label={o.title}>
      <!-- Not a <button>: the library ignores the keyboard on form controls. -->
      <span class="drag-handle" use:dragHandle role="button" tabindex="0" aria-label={`Sposta ${o.title}`}><Icon name="grip" size={22} /></span>
      <span class="stop-num">{i + 1}</span>
      <span class="reorder-title">{o.title}</span>
    </div>
  {/each}
</div>

<style>
  .reorder-hint {
    margin: 0 0 12px;
    padding: 8px 12px;
    border: 1px dashed var(--c-accent);
    border-radius: var(--r-sm);
    background: var(--c-accent-soft);
    color: var(--c-accent-ink);
    font-size: var(--fs-sm);
  }
  .reorder-list { display: flex; flex-direction: column; gap: 8px; }
  .reorder-item {
    user-select: none;
    -webkit-user-select: none;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 58px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 6px 12px 6px 4px;
  }
  /* Keyboard drag: the library moves the focus from the handle to the row. */
  .reorder-item:focus { outline: 2px solid var(--c-accent); outline-offset: 2px; }
  /* Row in the air: a copy that the library appends to <body>, with inline borders. */
  :global(#dnd-action-dragged-el).reorder-item {
    border-color: var(--c-accent) !important;
    box-shadow: var(--shadow-md);
    outline: none;
  }
  .drag-handle {
    flex: none;
    width: 44px;
    height: 44px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 10px;
    color: var(--muted);
    cursor: grab;
    touch-action: none;
    -webkit-touch-callout: none;
  }
  .drag-handle:focus-visible { outline: 2px solid var(--c-accent); outline-offset: -2px; }
  .stop-num {
    flex: none;
    width: 28px;
    height: 28px;
    border-radius: 50%;
    background: var(--c-primary-soft);
    color: var(--c-primary-deep);
    font-family: var(--font-mono);
    font-size: 0.78rem;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .reorder-title { flex: 1; min-width: 0; font-family: var(--font-display); font-weight: 600; color: var(--c-primary-deep); line-height: 1.25; }
</style>
