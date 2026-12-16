<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { tick } from "svelte";
  import type { Day } from "../../shared/trip.js";
  import { formatStopTime } from "../lib/format.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import ImgFrame from "../components/ImgFrame.svelte";

  let { day, index, onnav, onclose }: { day: Day; index: number; onnav: (index: number) => void; onclose: () => void } = $props();

  const stop = $derived(day.stops[index]!);
  // -1 = "Vedi tutti"
  let sub = $state(0);
  let body: HTMLElement | undefined = $state();
  const shown = $derived(sub === -1 ? stop.places : stop.places.slice(sub, sub + 1));
  const meta = $derived([formatStopTime(stop), stop.badge].filter(Boolean).join(" · "));

  $effect(() => {
    stop;
    sub = 0;
  });
  $effect(() => {
    shown;
    tick().then(() => {
      if (body) body.scrollTop = 0;
      hydrateImages(body ?? null);
    });
  });
  $effect(() => {
    document.body.classList.add("no-scroll");
    return () => document.body.classList.remove("no-scroll");
  });

  function onKey(e: KeyboardEvent) {
    // The lightbox handles its own Escape first.
    if (e.key === "Escape" && !document.querySelector(".lightbox.open")) onclose();
  }
</script>

<svelte:window onkeydown={onKey} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="modal-backdrop open" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="modal-sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
    <div class="modal-head">
      <div class="modal-head-info">
        <div class="modal-time">{meta}</div>
        <h3 class="modal-title" id="sheet-title">{stop.title}</h3>
      </div>
      <button type="button" class="icon-close" aria-label="Chiudi scheda" onclick={onclose}>✕</button>
    </div>
    {#if stop.places.length > 1}
      <div class="subtab-bar" role="tablist">
        {#each stop.places as p, i (p.id)}
          <button type="button" role="tab" aria-selected={sub === i} class="subtab-btn" class:active={sub === i} onclick={() => (sub = i)}>{i + 1}. {p.name}</button>
        {/each}
        <button type="button" role="tab" aria-selected={sub === -1} class="subtab-btn" class:active={sub === -1} onclick={() => (sub = -1)}>Vedi tutti</button>
      </div>
    {/if}
    <div class="modal-body" bind:this={body}>
      {#if stop.places.length === 0}
        {#if stop.summary}<div class="detail-box">{@html renderRichText(stop.summary)}</div>{:else}<p class="empty-note">Nessun dettaglio per questa tappa.</p>{/if}
      {/if}
      {#each shown as p (p.id)}
        <div class="place-block">
          {#if stop.places.length > 1}<h4>{p.name}</h4>{/if}
          <ImgFrame title={p.name} wiki={p.wiki} commons={p.commons} />
          {#if p.history}<div class="detail-box"><strong>Storia &amp; Contesto</strong>{@html renderRichText(p.history)}</div>{/if}
          {#if p.observe}<div class="detail-box"><strong>Cosa Osservare</strong>{@html renderRichText(p.observe)}</div>{/if}
          {#if p.curiosity}<div class="detail-box curiosity"><strong>Curiosità &amp; Aneddoti</strong>{@html renderRichText(p.curiosity)}</div>{/if}
          {#if p.tips}<div class="detail-box tip"><strong>Consigli Pratici</strong>{@html renderRichText(p.tips)}</div>{/if}
        </div>
      {/each}
    </div>
    <div class="modal-foot">
      <button type="button" class="modal-nav-btn" disabled={index === 0} onclick={() => onnav(index - 1)}>← Precedente</button>
      <button type="button" class="modal-nav-btn" disabled={index === day.stops.length - 1} onclick={() => onnav(index + 1)}>Successiva →</button>
    </div>
  </div>
</div>
