<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Stop } from "../../shared/trip.js";

  let { type, children }: { type: "time" | Stop["badgeType"]; children: Snippet } = $props();
</script>

<span class="badge {type}">{@render children()}</span>

<style>
  .badge {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 6px;
  }
  .time {
    font-size: 0.74rem;
    background: var(--c-primary-soft);
    color: var(--c-primary-deep);
  }
  .booked {
    background: var(--c-accent-soft);
    color: var(--c-accent-ink);
    border: 1px solid color-mix(in srgb, var(--c-accent) 35%, var(--c-accent-soft));
    text-transform: uppercase;
  }
  .tag {
    font-weight: 500;
    background: var(--card-alt);
    color: var(--muted);
    border: 1px solid var(--border);
  }
  .walkin {
    background: var(--brick-soft);
    color: var(--brick);
    border: 1px solid #E4C3B4;
  }
</style>
