<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { GuideEntry } from "../../shared/trip.js";
  import { categories, groupGuide, showFilters, validFilter } from "../lib/guide.js";
  import FilterChips from "../components/FilterChips.svelte";

  let { guide }: { guide: GuideEntry[] } = $props();
  const all = $derived(groupGuide(guide, "tip"));
  const cats = $derived(categories(all));
  let picked = $state("Tutti");
  // With the chips hidden nothing can be filtered, so a stale pick never hides entries.
  const filter = $derived(showFilters(cats) ? validFilter(picked, cats) : "Tutti");
  const items = $derived(filter === "Tutti" ? all : all.filter((t) => t.category === filter));
</script>

<div class="section-head phone-sr">
  <div class="section-kicker">Guida</div>
  <h2>Consigli</h2>
  <p>Vivere il viaggio al meglio: abitudini, trucchi e curiosità del posto.</p>
</div>
{#if all.length === 0}
  <p class="empty-note">Nessun consiglio in guida per questo viaggio.</p>
{:else}
  <FilterChips {cats} value={filter} onpick={(c) => (picked = c)} label="Filtra i consigli per categoria" />
  <div class="card-grid">
    {#each items as t (t.id)}
      <article class="editorial-card">
        <div class="editorial-body">
          {#if t.category}<span class="badge-tag" style="align-self:flex-start;">{t.category}</span>{/if}
          <h3>{t.title}</h3>
          <p>{@html renderRichText(t.body)}</p>
        </div>
      </article>
    {/each}
  </div>
{/if}
