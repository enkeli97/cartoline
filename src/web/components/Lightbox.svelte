<script lang="ts">
  import { dialogFocus } from "../lib/focus.js";
  let { src, caption, onclose }: { src: string; caption: string; onclose: () => void } = $props();
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && onclose()} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="lightbox" role="dialog" aria-modal="true" aria-label={caption || "Immagine"} tabindex="-1" onclick={(e) => e.target === e.currentTarget && onclose()} use:dialogFocus={{ initial: ".lb-close" }}>
  <button type="button" class="lb-close" aria-label="Chiudi immagine" onclick={onclose}>✕</button>
  <img {src} alt={caption} referrerpolicy="no-referrer" />
  <div class="lb-cap">{caption}</div>
</div>

<style>
  .lightbox {
    position: fixed;
    inset: 0;
    z-index: var(--z-lightbox);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 20px;
    background: color-mix(in srgb, var(--c-primary-deep) 40%, #000 94%);
  }
  .lightbox:focus { outline: none; }
  .lb-close {
    position: fixed;
    top: calc(14px + var(--safe-top));
    right: calc(14px + var(--safe-right));
    width: 44px;
    height: 44px;
    border-radius: 50%;
    border: 1px solid rgba(255, 255, 255, 0.3);
    background: rgba(255, 255, 255, 0.12);
    color: #fff;
    font-size: 1.2rem;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  img {
    max-width: 94vw;
    max-height: 76dvh;
    border-radius: 10px;
    object-fit: contain;
  }
  .lb-cap {
    margin-top: 12px;
    color: #F5F1E8;
    font-size: 0.9rem;
    text-align: center;
    max-width: 640px;
  }
</style>
