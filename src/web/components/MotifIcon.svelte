<script lang="ts">
  import { motifFor } from "../lib/motifs.js";
  let {
    name,
    size = 24,
    strokeWidth = 1.7,
    class: cls = "",
  }: { name: string | null | undefined; size?: number | string; strokeWidth?: number; class?: string } = $props();
  const motif = $derived(motifFor(name));
</script>

<svg
  class={cls}
  width={size}
  height={size}
  viewBox="0 0 24 24"
  aria-hidden="true"
  focusable="false"
  fill={motif.mode === "fill" ? "currentColor" : "none"}
  stroke={motif.mode === "stroke" ? "currentColor" : "none"}
  stroke-width={motif.mode === "stroke" ? strokeWidth : undefined}
  stroke-linecap="round"
  stroke-linejoin="round"
>
  {#each motif.paths as d, i (i)}<path {d} />{/each}
</svg>
