<script lang="ts">
  import type { GuideEntry } from "../../shared/trip.js";
  import { renderRichText } from "../lib/richtext.js";
  import Badge from "./Badge.svelte";
  import ImgFrame from "./ImgFrame.svelte";

  let {
    entry,
    badge = "",
    badgeType = "tag",
    image = false,
    caption,
    where = "",
  }: {
    entry: GuideEntry;
    badge?: string | null;
    badgeType?: "time" | "tag";
    image?: boolean;
    /** Lightbox caption; the title if missing. */
    caption?: string;
    /** Rich text under the body: where to find it. */
    where?: string;
  } = $props();
</script>

<article class="guide-card">
  {#if image}<ImgFrame title={entry.title} wiki={entry.wiki} commons={entry.commons} {caption} />{/if}
  <div class="body">
    {#if badge}<div class="badge-row"><Badge type={badgeType}>{badge}</Badge></div>{/if}
    <h3>{entry.title}</h3>
    <p>{@html renderRichText(entry.body)}</p>
    {#if where}<div class="where">{@html renderRichText(where)}</div>{/if}
  </div>
</article>

<style>
  .guide-card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .guide-card :global(.img-frame) {
    height: 185px;
    border: none;
    border-bottom: 1px solid var(--border);
    border-radius: 0;
  }
  .body {
    padding: 14px 16px 16px;
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .badge-row { display: flex; }
  h3 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.08rem;
    color: var(--c-primary-deep);
    line-height: 1.25;
  }
  p {
    margin: 0;
    font-size: 0.88rem;
    color: var(--muted);
  }
  .where {
    margin-top: auto;
    padding-top: 10px;
    border-top: 1px dashed var(--border);
    font-size: 0.83rem;
    color: var(--ink);
  }
  .where :global(strong) { color: var(--c-primary-deep); }
</style>
