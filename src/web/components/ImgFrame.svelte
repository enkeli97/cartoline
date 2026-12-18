<script lang="ts">
  import { getContext } from "svelte";
  import MotifIcon from "./MotifIcon.svelte";
  let { title, wiki, commons, caption }: { title: string; wiki: string | null; commons: string | null; caption?: string } = $props();
  // TripShell provides the trip's motif so placeholders match the place.
  const motif = getContext<(() => string | undefined) | undefined>("cartoline:motif");
</script>

<div class="img-frame">
  <div class="img-placeholder">
    <MotifIcon name={motif?.()} size="26" class="img-placeholder-icon" />
    <span>{title}</span>
  </div>
  <img data-wiki={wiki ?? ""} data-commons={commons ?? ""} data-cap={caption ?? title} alt={title} referrerpolicy="no-referrer" />
</div>

<style>
  /* The parent sets the size (`:global(.img-frame)`); the image fades in and is never display: none. */
  .img-frame {
    position: relative;
    width: 100%;
    height: 165px;
    border-radius: 10px;
    overflow: hidden;
    background: linear-gradient(135deg, var(--c-primary-soft), var(--card-alt));
    border: 1px solid var(--border);
    grid-column: 1 / -1;
  }
  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0;
    transition: opacity 0.35s ease;
    display: block;
    cursor: zoom-in;
  }
  /* Both classes are set by lib/wiki-images.ts. */
  img:global(.loaded) { opacity: 1; }
  .img-frame:global(.has-img) .img-placeholder { opacity: 0; }
  .img-placeholder {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    color: var(--c-primary);
    font-family: var(--font-mono);
    font-size: 0.7rem;
    text-align: center;
    padding: 8px;
    pointer-events: none;
  }
  .img-placeholder :global(.img-placeholder-icon) { opacity: 0.55; }
</style>
