<script lang="ts">
  import { dialogFocus } from "../lib/focus.js";
  let { src, caption, onclose }: { src: string; caption: string; onclose: () => void } = $props();
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onclose()} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="lightbox open" role="dialog" aria-modal="true" aria-label={caption || "Immagine"} tabindex="-1" onclick={(e) => e.target === e.currentTarget && onclose()} use:dialogFocus={{ initial: ".lb-close" }}>
  <button type="button" class="lb-close" aria-label="Chiudi immagine" onclick={onclose}>✕</button>
  <img {src} alt={caption} referrerpolicy="no-referrer" />
  <div class="lb-cap">{caption}</div>
</div>
