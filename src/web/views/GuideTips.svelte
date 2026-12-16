<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { GuideEntry } from "../../shared/trip.js";
  import { categories, groupGuide, validFilter } from "../lib/guide.js";

  let { guide }: { guide: GuideEntry[] } = $props();
  const all = $derived(groupGuide(guide, "tip"));
  const cats = $derived(categories(all));
  let picked = $state("Tutti");
  const filter = $derived(validFilter(picked, cats));
  const items = $derived(filter === "Tutti" ? all : all.filter((t) => t.category === filter));
</script>

<div class="section-head">
  <div class="section-kicker">Vivere il viaggio al meglio</div>
  <h2>Tips &amp; Curiosità</h2>
</div>
{#if all.length === 0}
  <p class="empty-note">Nessun consiglio in guida per questo viaggio.</p>
{:else}
  <div class="filter-row">
    {#each cats as c (c)}
      <button type="button" class="filter-btn" class:active={filter === c} onclick={() => (picked = c)}>{c}</button>
    {/each}
  </div>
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
