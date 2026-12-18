<script lang="ts">
  import { dialogFocus } from "../lib/focus.js";
  let {
    message,
    confirmLabel,
    busy = false,
    onconfirm,
    oncancel,
  }: { message: string; confirmLabel: string; busy?: boolean; onconfirm: () => void; oncancel: () => void } = $props();

  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      oncancel();
    }
  }
</script>

<svelte:window onkeydown={onKey} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="confirm-backdrop" onclick={(e) => e.target === e.currentTarget && oncancel()}>
  <div class="confirm-box" role="alertdialog" aria-modal="true" aria-describedby="confirm-msg" use:dialogFocus={{ initial: ".btn-ghost" }}>
    <p id="confirm-msg">{message}</p>
    <div class="confirm-actions">
      <button type="button" class="btn-ghost" disabled={busy} onclick={oncancel}>Annulla</button>
      <button type="button" class="btn-danger" disabled={busy} onclick={onconfirm}>{busy ? "Attendi…" : confirmLabel}</button>
    </div>
  </div>
</div>

<style>
  .confirm-backdrop {
    position: fixed;
    inset: 0;
    z-index: var(--z-confirm);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: color-mix(in srgb, var(--c-primary-deep) 60%, transparent);
  }
  .confirm-box {
    width: 100%;
    max-width: 380px;
    padding: 18px;
    background: var(--card);
    border-radius: 14px;
    border-top: 3px solid var(--c-accent);
  }
  .confirm-box:focus { outline: none; }
  p { margin: 0 0 16px; font-family: var(--font-display); font-size: 1.05rem; color: var(--c-primary-deep); }
  .confirm-actions { display: flex; gap: 10px; justify-content: flex-end; }
</style>
