<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { heroHeading } from "../lib/editing.js";
  import type { TripDoc } from "../../shared/trip.js";
  let { trip, done, total, diary = false }: { trip: TripDoc; done: number; total: number; diary?: boolean } = $props();
  const heading = $derived(heroHeading(trip, diary ? "diary" : ""));
  const pct = $derived(total ? Math.round((done / total) * 100) : 0);
</script>

<section class="hero">
  <div class="hero-inner">
    <div class="hero-eyebrow">{trip.theme.eyebrow}</div>
    <h1>{heading.title}</h1>
    {#if heading.eyebrowOverride}<div class="hero-eyebrow">{heading.eyebrowOverride}</div>{/if}
    {#if trip.intro}<p class="hero-meta">{@html renderRichText(trip.intro)}</p>{/if}
    <div class="progress-wrap">
      <span>Tappe: {done} / {total}</span>
      <div class="progress-track"><div class="progress-fill" style:width="{pct}%"></div></div>
    </div>
  </div>
</section>
