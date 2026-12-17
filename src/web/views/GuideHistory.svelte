<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { Day, GuideEntry } from "../../shared/trip.js";
  import { groupGuide } from "../lib/guide.js";

  let { guide, days, onjump }: { guide: GuideEntry[]; days: Day[]; onjump: (dayId: string, stopId: string) => void } = $props();
  const chapters = $derived(groupGuide(guide, "history"));
  const glossary = $derived(groupGuide(guide, "glossary"));

  type Link = { label: string; view: string; id: string };
  function linksOf(e: GuideEntry): Link[] {
    const raw = e.extra.links;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (l): l is Link => !!l && typeof l.label === "string" && typeof l.view === "string" && typeof l.id === "string",
    );
  }
  // Only keep links that still point at an existing stop (stops can be deleted).
  const exists = (l: Link) => days.some((d) => d.id === l.view && d.stops.some((s) => s.id === l.id));
</script>

<div class="section-head phone-sr">
  <div class="section-kicker">Guida</div>
  <h2>Storia</h2>
  <p>Un filo storico legato ai luoghi che visitiamo: tocca un tag per saltare alla tappa.</p>
</div>
{#if chapters.length === 0}
  <p class="empty-note">Nessun capitolo di storia per questo viaggio.</p>
{:else}
  <div class="timeline">
    {#each chapters as h (h.id)}
      <article class="tl-card">
        {#if h.category}<div class="tl-era">{h.category}</div>{/if}
        <h3>{h.title}</h3>
        <p>{@html renderRichText(h.body)}</p>
        <div class="tl-tags">
          {#each linksOf(h).filter(exists) as l (l.view + l.id)}
            <button type="button" class="jump-tag" onclick={() => onjump(l.view, l.id)}>{l.label} →</button>
          {/each}
        </div>
      </article>
    {/each}
  </div>
{/if}
{#if glossary.length}
  <div class="section-head glossary-head">
    <div class="section-kicker">Parole da conoscere</div>
    <h2>Mini-glossario</h2>
  </div>
  <div class="card-grid">
    {#each glossary as g (g.id)}
      <article class="editorial-card"><div class="editorial-body"><h3>{g.title}</h3><p>{@html renderRichText(g.body)}</p></div></article>
    {/each}
  </div>
{/if}

<style>
  /* Running text: the timeline keeps a readable width on wide screens. */
  .timeline { max-width: 880px; }
  .glossary-head { margin-top: 8px; }
</style>
