<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import { tick } from "svelte";
  import type { GuideEntry } from "../../shared/trip.js";
  import { groupGuide } from "../lib/guide.js";
  import { hydrateImages } from "../lib/wiki-images.js";
  import ImgFrame from "../components/ImgFrame.svelte";

  let { guide }: { guide: GuideEntry[] } = $props();
  const items = $derived(groupGuide(guide, "art"));
  let root: HTMLElement | undefined = $state();

  $effect(() => {
    items;
    tick().then(() => hydrateImages(root ?? null));
  });
</script>

<div bind:this={root}>
  <div class="section-head">
    <div class="section-kicker">Pinacoteca &amp; musei</div>
    <h2>Arte &amp; Musei: gli imperdibili</h2>
    <p>Tocca un'immagine per ingrandirla.</p>
  </div>
  {#if items.length === 0}
    <p class="empty-note">Nessuna opera in guida per questo viaggio.</p>
  {:else}
    <div class="card-grid three">
      {#each items as a (a.id)}
        {@const artist = typeof a.extra.artist === "string" ? a.extra.artist : ""}
        <article class="editorial-card">
          <ImgFrame title={a.title} wiki={a.wiki} commons={a.commons} caption={artist ? `${artist} — ${a.title}` : a.title} />
          <div class="editorial-body">
            {#if artist}<span class="badge-time" style="align-self:flex-start;">{artist}</span>{/if}
            <h3>{a.title}</h3>
            <p>{@html renderRichText(a.body)}</p>
          </div>
        </article>
      {/each}
    </div>
  {/if}
</div>
