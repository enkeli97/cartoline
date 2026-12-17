<script lang="ts">
  import { getContext } from "svelte";
  import MotifIcon from "./MotifIcon.svelte";
  let { title, wiki, commons, caption }: { title: string; wiki: string | null; commons: string | null; caption?: string } = $props();
  // TripShell provides the trip's motif so placeholders match the place.
  const motif = getContext<(() => string | undefined) | undefined>("cartoline:motif");
</script>

<div class="img-frame">
  <div class="img-placeholder">
    <MotifIcon name={motif?.()} size="26" class="img-placeholder-icon" />
    <span>{title}</span>
  </div>
  <img data-wiki={wiki ?? ""} data-commons={commons ?? ""} data-cap={caption ?? title} alt={title} referrerpolicy="no-referrer" />
</div>
