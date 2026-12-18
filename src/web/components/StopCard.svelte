<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { Stop } from "../../shared/trip.js";
  import { formatStopTime } from "../lib/format.js";
  import Badge from "./Badge.svelte";
  import ImgFrame from "./ImgFrame.svelte";

  let {
    stop,
    index,
    done,
    pulse = false,
    open = false,
    mapsUrl = null,
    onopen,
    ontoggle,
    onhover,
  }: {
    stop: Stop;
    index: number;
    done: boolean;
    pulse?: boolean;
    /** Its detail is open beside the list. */
    open?: boolean;
    /** Link to Google Maps, for when there is no map beside or above the list. */
    mapsUrl?: string | null;
    onopen: () => void;
    ontoggle: (done: boolean) => void;
    /** Pointer over or focus inside the card (true) and out again (false): highlights the marker. */
    onhover?: (on: boolean) => void;
  } = $props();
  const time = $derived(formatStopTime(stop));

  function onCardClick(e: MouseEvent) {
    // The check toggles and the link leaves; they do not open the detail. The image opens the detail like the rest of the card.
    if ((e.target as HTMLElement).closest(".check-hit, .stop-maps")) return;
    onopen();
  }
  function onTitleClick(e: MouseEvent) {
    // The title button is inside the clickable card: open once, not twice.
    e.stopPropagation();
    onopen();
  }
  function onFocusOut(e: FocusEvent) {
    const next = e.relatedTarget as Node | null;
    if (!next || !(e.currentTarget as HTMLElement).contains(next)) onhover?.(false);
  }
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<article
  class="stop-card"
  class:done
  class:pulse
  class:open
  data-stop-id={stop.id}
  onclick={onCardClick}
  onpointerenter={(e) => e.pointerType === "mouse" && onhover?.(true)}
  onpointerleave={(e) => e.pointerType === "mouse" && onhover?.(false)}
  onfocusin={() => onhover?.(true)}
  onfocusout={onFocusOut}
>
  <div class="stop-left">
    <div class="stop-num">{index + 1}</div>
    <label class="check-hit">
      <input type="checkbox" class="stop-check" checked={done} aria-label={`Segna come fatta: ${stop.title}`} onchange={(e) => ontoggle(e.currentTarget.checked)} />
    </label>
  </div>
  <div class="stop-main">
    <div class="stop-meta">
      {#if time}<Badge type="time">{time}</Badge>{/if}
      {#if stop.badge}<Badge type={stop.badgeType}>{stop.badge}</Badge>{/if}
    </div>
    <h3 class="stop-title"><button type="button" class="stop-open" aria-current={open ? "true" : undefined} onclick={onTitleClick}>{stop.title}</button></h3>
    {#if stop.summary}<p class="stop-summary">{@html renderRichText(stop.summary)}</p>{/if}
    {#if stop.places.length}
      <div class="subplace-tags">
        {#each stop.places as p (p.id)}<span class="sub-pill">{p.name}</span>{/each}
      </div>
    {/if}
    {#if mapsUrl}<a class="stop-maps" href={mapsUrl} target="_blank" rel="noopener noreferrer" aria-label={`Apri in Google Maps: ${stop.title}`}>Apri in Google Maps</a>{/if}
  </div>
  <ImgFrame title={stop.title} wiki={stop.wiki} commons={stop.commons} />
</article>

<style>
  .stop-card {
    background: var(--card);
    border: 1px solid var(--border);
    border-left: 4px solid var(--c-primary);
    border-radius: var(--radius);
    padding: 14px;
    display: grid;
    grid-template-columns: 32px 1fr;
    gap: 12px;
    cursor: pointer;
    transition: border-color 0.15s, background 0.15s, box-shadow 0.15s, transform 0.15s;
    /* Scrolled into view it stops below the phone's sticky top bar. */
    scroll-margin-top: calc(var(--topbar-h) + var(--safe-top) + 16px);
  }
  @media (min-width: 1024px) {
    .stop-card { scroll-margin-top: 16px; }
  }
  .stop-card:hover, .stop-card.open {
    border-color: var(--c-accent);
    box-shadow: var(--shadow-md);
  }
  .stop-card:focus-within { border-color: var(--c-accent); }
  .stop-card.done {
    background: color-mix(in srgb, var(--c-primary-soft) 45%, var(--card));
    border-left-color: color-mix(in srgb, var(--c-primary) 55%, #fff);
  }
  .stop-card.done .stop-title { text-decoration: line-through; color: var(--muted); }
  .stop-card.done .stop-open { color: var(--muted); }
  .stop-card.pulse { animation: stop-pulse 1.6s ease-out; border-color: var(--c-accent); }
  @keyframes stop-pulse {
    0%, 60% { box-shadow: 0 0 0 4px color-mix(in srgb, var(--c-accent) 45%, transparent); }
    100% { box-shadow: 0 0 0 0 transparent; }
  }

  /* Image beside the text when the list column is wide enough (the list is the container):
     a thumbnail next to the desktop map, the full frame on wider columns. */
  @container stop-list (min-width: 420px) {
    .stop-card { grid-template-columns: 34px 1fr 128px; align-items: start; }
    .stop-card :global(.img-frame) {
      grid-column: auto;
      width: 128px;
      height: 96px;
    }
  }
  @container stop-list (min-width: 640px) {
    .stop-card { grid-template-columns: 34px 1fr 176px; }
    .stop-card :global(.img-frame) {
      width: 176px;
      height: 118px;
    }
  }
  /* The card image opens the detail with the rest of the card; zoom lives in the detail. */
  .stop-card :global(.img-frame img) { cursor: pointer; }

  .stop-left {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding-top: 2px;
  }
  .stop-num {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--c-primary-soft);
    color: var(--c-primary-deep);
    font-family: var(--font-mono);
    font-size: 0.74rem;
    font-weight: 600;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .check-hit {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    margin: -10px;
    cursor: pointer;
  }
  .stop-check {
    width: 20px;
    height: 20px;
    accent-color: var(--c-primary);
    cursor: pointer;
  }

  .stop-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 5px;
  }
  .stop-title {
    margin: 0 0 5px;
    font-family: var(--font-display);
    font-size: 1.08rem;
    font-weight: 600;
    color: var(--ink);
    line-height: 1.25;
  }
  .stop-open { all: unset; cursor: pointer; display: inline; }
  .stop-open:focus-visible { outline: 2px solid var(--c-accent); outline-offset: 2px; }
  .stop-summary {
    margin: 0 0 8px;
    font-size: 0.88rem;
    color: var(--muted);
  }
  .stop-maps {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-bottom: -10px;
    color: var(--c-primary-deep);
    font-size: var(--fs-sm);
    font-weight: 600;
  }
  .subplace-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }
  .sub-pill {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    background: var(--card-alt);
    color: var(--c-primary-deep);
    border: 1px solid var(--border);
    padding: 2px 8px;
    border-radius: var(--r-pill);
  }
</style>
