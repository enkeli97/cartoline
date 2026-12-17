<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { tick } from "svelte";
  import type { GuideEntry } from "../../shared/trip.js";
  import { categories, groupGuide, showFilters, validFilter } from "../lib/guide.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import ImgFrame from "../components/ImgFrame.svelte";
  import FilterChips from "../components/FilterChips.svelte";

  let { guide }: { guide: GuideEntry[] } = $props();
  const all = $derived(groupGuide(guide, "food"));
  const cats = $derived(categories(all));
  let picked = $state("Tutti");
  // With the chips hidden nothing can be filtered, so a stale pick never hides entries.
  const filter = $derived(showFilters(cats) ? validFilter(picked, cats) : "Tutti");
  const items = $derived(filter === "Tutti" ? all : all.filter((f) => f.category === filter));
  let root: HTMLElement | undefined = $state();

  $effect(() => {
    items;
    tick().then(() => hydrateImages(root ?? null));
  });
</script>

<div bind:this={root}>
  <div class="section-head">
    <div class="section-kicker">Guida</div>
    <h2>Cibo tipico &amp; dove mangiarlo</h2>
  </div>
  {#if all.length === 0}
    <p class="empty-note">Nessun contenuto di cucina per questo viaggio.</p>
  {:else}
    <FilterChips {cats} value={filter} onpick={(c) => (picked = c)} label="Filtra il cibo per categoria" />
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
