<script lang="ts">
  let {
    kicker,
    title,
    intro = "",
    inTopBar = false,
  }: {
    kicker: string;
    title: string;
    intro?: string;
    /** The phone's top bar already shows this title: there, only `intro` stays visible. */
    inTopBar?: boolean;
  } = $props();
</script>

<div class="section-head" class:in-top-bar={inTopBar} class:bare={!intro}>
  <div class="kicker">{kicker}</div>
  <h2>{title}</h2>
  {#if intro}<p>{intro}</p>{/if}
</div>

<style>
  .section-head { margin-bottom: 16px; }
  .kicker {
    font-family: var(--font-mono);
    font-size: 0.72rem;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--brick);
    font-weight: 600;
    margin-bottom: 4px;
  }
  h2 {
    margin: 0 0 6px;
    font-family: var(--font-display);
    font-size: clamp(1.45rem, 4.6vw, 1.9rem);
    letter-spacing: -0.005em;
    color: var(--c-primary-deep);
    line-height: 1.2;
  }
  p {
    margin: 0;
    max-width: 70ch;
    color: var(--muted);
    font-size: 0.92rem;
  }

  /* Still there for screen readers. */
  @media (max-width: 767.98px) {
    .in-top-bar > .kicker,
    .in-top-bar > h2 {
      position: absolute;
      width: 1px;
      height: 1px;
      margin: -1px;
      padding: 0;
      overflow: hidden;
      clip: rect(0 0 0 0);
      white-space: nowrap;
      border: 0;
    }
    /* Nothing visible left: no empty gap under the top bar. */
    .in-top-bar.bare { margin-bottom: 0; }
  }
</style>
