<script lang="ts">
  import type { GuideEntry } from "../../shared/trip.js";
  import { categories, groupGuide, showFilters, validFilter } from "../lib/guide.js";
  import CardGrid from "../components/CardGrid.svelte";
  import FilterChips from "../components/FilterChips.svelte";
  import GuideCard from "../components/GuideCard.svelte";
  import SectionHead from "../components/SectionHead.svelte";

  let { guide }: { guide: GuideEntry[] } = $props();
  const all = $derived(groupGuide(guide, "tip"));
  const cats = $derived(categories(all));
  let picked = $state("Tutti");
  // With the chips hidden nothing can be filtered, so a stale pick never hides entries.
  const filter = $derived(showFilters(cats) ? validFilter(picked, cats) : "Tutti");
  const items = $derived(filter === "Tutti" ? all : all.filter((t) => t.category === filter));
</script>

<SectionHead kicker="Guida" title="Consigli" intro="Vivere il viaggio al meglio: abitudini, trucchi e curiosità del posto." inTopBar />
{#if all.length === 0}
  <p class="empty-note">Nessun consiglio in guida per questo viaggio.</p>
{:else}
  <FilterChips {cats} value={filter} onpick={(c) => (picked = c)} label="Filtra i consigli per categoria" />
  <CardGrid>
    {#each items as t (t.id)}
      <GuideCard entry={t} badge={t.category} />
    {/each}
  </CardGrid>
{/if}
