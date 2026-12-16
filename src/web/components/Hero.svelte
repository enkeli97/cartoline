<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { heroHeading } from "../lib/editing.js";
  import type { TripDoc } from "../../shared/trip.js";
  import MotifIcon from "./MotifIcon.svelte";
  let { trip, done, total, diary = false }: { trip: TripDoc; done: number; total: number; diary?: boolean } = $props();
  const heading = $derived(heroHeading(trip, diary ? "diary" : ""));
  const pct = $derived(total ? Math.round((done / total) * 100) : 0);
</script>

<section class="hero">
  <MotifIcon name={trip.theme.motif} class="hero-watermark" strokeWidth={1.2} size="220" />
  <div class="hero-inner">
    <div class="hero-eyebrow">{trip.theme.eyebrow}</div>
    <h1>{heading.title}</h1>
    {#if heading.eyebrowOverride}<div class="hero-eyebrow">{heading.eyebrowOverride}</div>{/if}
    {#if trip.intro}<p class="hero-meta">{@html renderRichText(trip.intro)}</p>{/if}
    <div class="progress-wrap">
      <span>Tappe: {done} / {total}</span>
      <div class="progress-track" role="progressbar" aria-label="Tappe completate" aria-valuemin="0" aria-valuemax={total} aria-valuenow={done}>
        <div class="progress-fill" style:width="{pct}%"></div>
      </div>
    </div>
  </div>
</section>
