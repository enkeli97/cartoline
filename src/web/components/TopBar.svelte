<script lang="ts">
  let { title, current, done, total }: { title: string; current: string; done: number; total: number } = $props();
  const pct = $derived(total ? Math.round((done / total) * 100) : 0);
</script>

<header class="topbar">
  <div class="tb-line">
    <span class="tb-trip">{title}</span>
    <span class="tb-count" aria-hidden="true">{done} / {total}</span>
  </div>
  <h1 class="tb-current">{current}</h1>
  <div class="tb-progress" role="progressbar" aria-label="Tappe fatte" aria-valuemin="0" aria-valuemax={total} aria-valuenow={done} aria-valuetext="{done} di {total} tappe fatte">
    <div class="tb-progress-fill" style:width="{pct}%"></div>
  </div>
</header>

<style>
  .topbar {
    position: relative;
    height: calc(var(--topbar-h) + var(--safe-top));
    padding: calc(8px + var(--safe-top)) max(16px, var(--safe-right)) 0 max(16px, var(--safe-left));
    background: color-mix(in srgb, var(--card) 96%, transparent);
    -webkit-backdrop-filter: blur(10px);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
  }
  /* Place stripe (flag or local palette) under the bar. */
  .topbar::after {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    bottom: -1px;
    height: 4px;
    background: var(--stripe);
  }
  .tb-line {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--c-accent-ink);
  }
  .tb-trip {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tb-count { flex: none; color: var(--muted); }
  .tb-current {
    margin: 1px 0 0;
    font-family: var(--font-display);
    font-size: var(--fs-lg);
    line-height: 1.25;
    color: var(--c-primary-deep);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .tb-progress {
    margin-top: 6px;
    height: 4px;
    border-radius: var(--r-pill);
    background: var(--border);
    overflow: hidden;
  }
  .tb-progress-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--c-primary), var(--c-accent-bright));
    transition: width 0.3s ease;
  }
</style>
