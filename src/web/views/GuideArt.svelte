<script lang="ts">
  import { tick } from "svelte";
  import type { GuideEntry } from "../../shared/trip.js";
  import { groupGuide } from "../lib/guide.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import CardGrid from "../components/CardGrid.svelte";
  import GuideCard from "../components/GuideCard.svelte";
  import SectionHead from "../components/SectionHead.svelte";

  let { guide }: { guide: GuideEntry[] } = $props();
  const items = $derived(groupGuide(guide, "art"));
  let root: HTMLElement | undefined = $state();

  $effect(() => {
    items;
    tick().then(() => hydrateImages(root ?? null));
  });
</script>

<div bind:this={root}>
  <SectionHead kicker="Guida" title="Arte & Musei: gli imperdibili" intro="Tocca un'immagine per ingrandirla." />
  {#if items.length === 0}
    <p class="empty-note">Nessuna opera in guida per questo viaggio.</p>
  {:else}
    <CardGrid>
      {#each items as a (a.id)}
        {@const artist = typeof a.extra.artist === "string" ? a.extra.artist : ""}
        <GuideCard entry={a} image badge={artist} badgeType="time" caption={artist ? `${artist} — ${a.title}` : a.title} />
      {/each}
    </CardGrid>
  {/if}
</div>
