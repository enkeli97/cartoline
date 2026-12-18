<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { Day, GuideEntry } from "../../shared/trip.js";
  import { groupGuide } from "../lib/guide.js";
  import CardGrid from "../components/CardGrid.svelte";
  import GuideCard from "../components/GuideCard.svelte";
  import SectionHead from "../components/SectionHead.svelte";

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

<SectionHead kicker="Guida" title="Storia" intro="Un filo storico legato ai luoghi che visitiamo: tocca un tag per saltare alla tappa." inTopBar />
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
  <div class="glossary">
    <SectionHead kicker="Parole da conoscere" title="Mini-glossario" />
    <CardGrid>
      {#each glossary as g (g.id)}<GuideCard entry={g} />{/each}
    </CardGrid>
  </div>
{/if}

<style>
  /* Running text: the timeline keeps a readable width on wide screens. */
  .timeline {
    max-width: 880px;
    border-left: 2px solid var(--c-accent);
    padding-left: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    margin-bottom: 24px;
  }
  .tl-card {
    position: relative;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 14px 16px;
  }
  .tl-card::before {
    content: "";
    position: absolute;
    left: -25px;
    top: 18px;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    background: var(--c-primary-deep);
    border: 2px solid var(--c-accent-bright);
  }
  .tl-era {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    font-weight: 600;
    color: var(--brick);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  h3 {
    margin: 4px 0 6px;
    font-family: var(--font-display);
    font-size: 1.06rem;
    color: var(--c-primary-deep);
  }
  .tl-card p { margin: 0 0 10px; font-size: 0.88rem; color: var(--muted); }
  .tl-tags { display: flex; flex-wrap: wrap; gap: 6px; }
  .jump-tag {
    min-height: 44px;
    background: var(--c-primary-soft);
    color: var(--c-primary-deep);
    border: 1px solid color-mix(in srgb, var(--c-primary) 25%, var(--c-primary-soft));
    border-radius: 999px;
    padding: 4px 10px;
    font-family: var(--font-mono);
    font-size: 0.73rem;
    font-weight: 600;
    cursor: pointer;
  }
  .glossary { margin-top: 8px; }
</style>
