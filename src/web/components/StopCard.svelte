<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { Stop } from "../../shared/trip.js";
  import { formatStopTime } from "../lib/format.js";
  import ImgFrame from "./ImgFrame.svelte";

  let {
    stop,
    index,
    done,
    pulse = false,
    onopen,
    ontoggle,
  }: { stop: Stop; index: number; done: boolean; pulse?: boolean; onopen: () => void; ontoggle: (done: boolean) => void } = $props();
  const time = $derived(formatStopTime(stop));

  function onCardClick(e: MouseEvent) {
    const t = e.target as HTMLElement;
    // Images open the lightbox, the check toggles; neither opens the sheet.
    if (t.closest(".img-frame") || t.closest(".check-hit")) return;
    onopen();
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<article class="stop-card" class:done class:pulse data-stop-id={stop.id} onclick={onCardClick}>
  <div class="stop-left">
    <div class="stop-num">{index + 1}</div>
    <label class="check-hit">
      <input type="checkbox" class="stop-check" checked={done} aria-label={`Segna come fatta: ${stop.title}`} onchange={(e) => ontoggle(e.currentTarget.checked)} />
    </label>
  </div>
  <div class="stop-main">
    <div class="stop-meta">
      {#if time}<span class="badge-time">{time}</span>{/if}
      {#if stop.badge}<span class="badge-{stop.badgeType}">{stop.badge}</span>{/if}
    </div>
    <h3 class="stop-title"><button type="button" class="stop-open" onclick={onopen}>{stop.title}</button></h3>
    {#if stop.summary}<p class="stop-summary">{@html renderRichText(stop.summary)}</p>{/if}
    {#if stop.places.length}
      <div class="subplace-tags">
        {#each stop.places as p (p.id)}<span class="sub-pill">{p.name}</span>{/each}
      </div>
    {/if}
  </div>
  <ImgFrame title={stop.title} wiki={stop.wiki} commons={stop.commons} />
</article>
