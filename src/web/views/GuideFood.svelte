<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { tick } from "svelte";
  import type { GuideEntry } from "../../shared/trip.js";
  import { categories, groupGuide } from "../lib/guide.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import ImgFrame from "../components/ImgFrame.svelte";

  let { guide }: { guide: GuideEntry[] } = $props();
  const all = $derived(groupGuide(guide, "food"));
  const cats = $derived(categories(all));
  let filter = $state("Tutti");
  const items = $derived(filter === "Tutti" ? all : all.filter((f) => f.category === filter));
  let root: HTMLElement | undefined = $state();

  $effect(() => {
    items;
    tick().then(() => hydrateImages(root ?? null));
  });
</script>

<div bind:this={root}>
  <div class="section-head">
    <div class="section-kicker">Gastronomia locale</div>
    <h2>Cibo tipico &amp; dove mangiarlo</h2>
  </div>
  {#if all.length === 0}
    <p class="empty-note">Nessun contenuto di cucina per questo viaggio.</p>
  {:else}
    <div class="filter-row">
      {#each cats as c (c)}
        <button type="button" class="filter-btn" class:active={filter === c} onclick={() => (filter = c)}>{c}</button>
      {/each}
    </div>
    <div class="card-grid">
      {#each items as f (f.id)}
        <article class="editorial-card">
          <ImgFrame title={f.title} wiki={f.wiki} commons={f.commons} />
          <div class="editorial-body">
            {#if f.category}<span class="badge-tag" style="align-self:flex-start;">{f.category}</span>{/if}
            <h3>{f.title}</h3>
            <p>{@html renderRichText(f.body)}</p>
            {#if typeof f.extra.where === "string" && f.extra.where}
              <div class="where-box">{@html renderRichText(f.extra.where)}</div>
            {/if}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
