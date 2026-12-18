<script lang="ts">
  import type { Snippet } from "svelte";

  // Error and empty states of a whole page: a title, a line or two, then the buttons.
  let {
    title,
    role,
    icon,
    children,
    actions,
  }: { title: string; role?: "alert"; icon?: Snippet; children: Snippet; actions?: Snippet } = $props();
</script>

<div class="state-box" {role}>
  {@render icon?.()}
  <h2>{title}</h2>
  {@render children()}
  {#if actions}<div class="actions">{@render actions()}</div>{/if}
</div>

<style>
  .state-box {
    max-width: 520px;
    margin: 24px auto;
    padding: 28px 22px;
    text-align: center;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 18px;
  }
  h2 { margin: 0 0 8px; font-family: var(--font-display); font-size: 1.4rem; color: var(--c-primary-deep); }
  .state-box :global(p) { margin: 0 0 12px; color: var(--muted); font-size: 0.95rem; }
  .state-box :global(p:last-child) { margin-bottom: 0; }
  .actions { display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
  /* A trip that does not load, on the phone: the buttons fill the width, one per line. */
  @media (max-width: 767.98px) {
    :global(.trip-error) .actions { flex-direction: column; }
  }
</style>
