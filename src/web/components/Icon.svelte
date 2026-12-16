<script lang="ts">
  import { ICONS, type IconName } from "../lib/icons.js";
  let { name, size = 20 }: { name: IconName; size?: number } = $props();
</script>

<svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
  {#each ICONS[name] as d, i (i)}<path {d} />{/each}
</svg>

<style>
  .icon { flex: none; }
</style>
