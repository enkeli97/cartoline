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
