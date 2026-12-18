<script lang="ts">
  import MotifIcon from "./MotifIcon.svelte";

  // The stamp of a trip, in its theme colours. Decorative. `empty`: the outline where a stamp will go.
  let { motif, large = false, empty = false }: { motif: string | null | undefined; large?: boolean; empty?: boolean } = $props();
</script>

<span class="stamp" class:large class:empty aria-hidden="true">
  <span class="paper">
    <span class="panel"><MotifIcon name={motif} size={large ? 32 : 20} strokeWidth={1.5} /></span>
  </span>
</span>

<style>
  .stamp {
    /* Panel, then the paper: a whole number of teeth per side, so every corner is cut the same way. */
    --pw: 28px;
    --ph: 33px;
    --w: 35px;
    --h: 40px;
    --tx: 5px;
    --ty: 5px;
    --hole: 1.5px;
    display: block;
    width: var(--w);
    height: var(--h);
    /* On the outside: the mask would cut a shadow of the paper itself. */
    filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.3));
  }
  .large { --pw: 44px; --ph: 52px; --w: 54px; --h: 60px; --tx: 6px; --ty: 6px; --hole: 1.8px; }
  .paper, .panel { display: grid; place-items: center; }
  .paper {
    width: 100%;
    height: 100%;
    background: #fff;
    /* A solid middle plus a sheet of holes centred on the edges: only the half holes on the edge remain. */
    mask:
      linear-gradient(#000 0 0) center / calc(100% - 2 * var(--hole)) calc(100% - 2 * var(--hole)) no-repeat,
      radial-gradient(circle, transparent var(--hole), #000 calc(var(--hole) + 0.4px)) calc(var(--tx) / -2) calc(var(--ty) / -2) / var(--tx) var(--ty);
  }
  .panel { width: var(--pw); height: var(--ph); background: var(--c-primary); color: var(--c-stamp-ink); }

  .empty { filter: none; }
  .empty .paper { mask: none; background: none; border: 1.5px dashed currentColor; }
  .empty .panel { background: none; color: inherit; }
  .empty { color: color-mix(in srgb, var(--brand-ink) 45%, var(--brand-paper)); }
</style>
