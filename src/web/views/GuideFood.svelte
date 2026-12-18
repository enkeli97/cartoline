<script lang="ts">
  import { tick } from "svelte";
  import type { GuideEntry } from "../../shared/trip.js";
  import { categories, groupGuide, showFilters, validFilter } from "../lib/guide.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import CardGrid from "../components/CardGrid.svelte";
  import GuideCard from "../components/GuideCard.svelte";
  import SectionHead from "../components/SectionHead.svelte";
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
  <SectionHead kicker="Guida" title="Cibo tipico & dove mangiarlo" />
  {#if all.length === 0}
    <p class="empty-note">Nessun contenuto di cucina per questo viaggio.</p>
  {:else}
    <FilterChips {cats} value={filter} onpick={(c) => (picked = c)} label="Filtra il cibo per categoria" />
    <CardGrid>
      {#each items as f (f.id)}
        <GuideCard entry={f} image badge={f.category} where={typeof f.extra.where === "string" ? f.extra.where : ""} />
      {/each}
    </CardGrid>
  {/if}
</div>
