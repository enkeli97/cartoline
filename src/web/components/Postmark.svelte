<script lang="ts">
  // The cancellation of a past trip's stamp: ring with place and last day, then the waves. Decorative.
  let { place, date }: { place: string; date: string } = $props();
  const squeezed = $derived([...place].length > 7);
</script>

<svg class="postmark" viewBox="0 0 90 60" width="90" height="60" aria-hidden="true" focusable="false">
  <g fill="none" stroke="currentColor" stroke-linecap="round">
    <circle cx="28" cy="30" r="24" stroke-width="2" />
    <circle cx="28" cy="30" r="18" stroke-width="0.8" />
    <path d="M54 20q6-4 12 0t12 0 M54 30q6-4 12 0t12 0 M54 40q6-4 12 0t12 0" stroke-width="2" />
  </g>
  <g fill="currentColor" text-anchor="middle">
    <text x="28" y="29" font-size="7" textLength={squeezed ? 32 : undefined} lengthAdjust={squeezed ? "spacingAndGlyphs" : undefined}>{place}</text>
    <text x="28" y="37" font-size="6">{date}</text>
  </g>
</svg>

<style>
  .postmark {
    display: block;
    color: var(--brand-paper);
    font-family: var(--font-mono);
    font-weight: 600;
    pointer-events: none;
  }
</style>
