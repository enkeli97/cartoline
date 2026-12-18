<script lang="ts">
  import { untrack } from "svelte";
  import { ApiError, errorMessage, type TripSummary } from "../lib/api.js";
  import { sync } from "../lib/offline.js";
  import { effectiveStatus, featuredTrip, localISODate, tripSections } from "../lib/home.js";
  import BrandMark from "../components/BrandMark.svelte";
  import OfflineBar from "../components/OfflineBar.svelte";
  import Postcard from "../components/Postcard.svelte";
  import StateBox from "../components/StateBox.svelte";

  let trips: TripSummary[] | null = $state(null);
  let savedAt = $state("");
  let waiting = $state(false);
  // The last read failed: the notice stays until one goes well.
  let failed = $state(false);
  let error = $state("");

  // Reads can overlap: an older one never replaces a newer one.
  let reads = 0;
  let shown = 0;
  /** In the background an error already on the screen stays until there is something better. */
  async function load(background = false) {
    const read = ++reads;
    if (!background) error = "";
    let fresh = false;
    try {
      await sync.trips((l) => {
        fresh = !l.cached;
        // The list on the screen is at least as new as the saved copy.
        if (read < shown || (l.cached && trips)) return;
        shown = read;
        trips = l.value;
        savedAt = l.savedAt;
        waiting = !!l.cached;
        if (!l.cached) failed = false;
      });
      error = "";
    } catch (e) {
      console.error("trips load failed", e);
      // A reload in the background that fails for the moment leaves the list as it is.
      if (trips && !(e instanceof ApiError && [401, 403].includes(e.status))) return;
      error = errorMessage(e);
    } finally {
      if (!fresh && read >= shown) failed = true;
    }
  }
  // At start, then whenever the server is back.
  const { resynced } = sync;
  $effect(() => {
    void $resynced;
    untrack(() => void load(true));
  });

  // Recomputed when the tab becomes visible again, so a tab left open past midnight updates.
  let today = $state(localISODate());
  function refreshToday() {
    if (document.visibilityState === "visible") today = localISODate();
  }
  const featured = $derived(trips ? featuredTrip<TripSummary>(trips, today) : null);
  const sections = $derived(trips ? tripSections<TripSummary>(trips, featured?.trip.id ?? null, today) : []);
</script>

<svelte:document onvisibilitychange={refreshToday} />

<header class="home-head">
  <div class="home-head-inner">
    <BrandMark size={44} />
    <div>
      <h1>Cartoline</h1>
      <div class="home-kicker">Antonio &amp; Francesca</div>
    </div>
  </div>
</header>

<main class="home" aria-busy={trips === null && !error}>
  {#if trips}<OfflineBar {savedAt} {waiting} {failed} />{/if}
  {#if error}
    <StateBox title="Impossibile caricare i viaggi" role="alert">
      <p>{error}</p>
      {#snippet actions()}<button type="button" class="btn-primary" onclick={() => load()}>Riprova</button>{/snippet}
    </StateBox>
  {:else if trips === null}
    <p class="visually-hidden" role="status">Caricamento dei viaggi…</p>
    <!-- Same boxes as the loaded page, title row included, so nothing moves when the trips arrive. -->
    <div aria-hidden="true">
      <div class="featured"><div class="skeleton skeleton-featured"></div></div>
      <div class="trip-section">
        <div class="trip-section-title">&nbsp;</div>
        <div class="trip-grid">
          <div class="skeleton skeleton-card"></div>
          <div class="skeleton skeleton-card"></div>
        </div>
      </div>
    </div>
  {:else if trips.length === 0}
    <StateBox title="Ancora nessun viaggio">
      {#snippet icon()}<span class="blank-postcard"><BrandMark size={56} /></span>{/snippet}
      <p>
        I viaggi si creano chiedendo a Claude. Per esempio: <em>«Crea un viaggio a Lisbona dal 22 al 25 aprile, con le
        tappe di ogni giorno, il cibo tipico e le prenotazioni»</em>.
      </p>
      <p>Appena Claude lo salva, il viaggio compare qui con i colori del posto.</p>
    </StateBox>
  {:else}
    {#if featured}
      <div class="featured">
        <Postcard large trip={featured.trip} kind={featured.kind === "ongoing" ? "ongoing" : "planned"} badge={featured.label} />
      </div>
    {/if}
    {#each sections as sec (sec.id)}
      <section class="trip-section" aria-labelledby={`sec-${sec.id}`}>
        <h2 class="trip-section-title" id={`sec-${sec.id}`}>{sec.title}</h2>
        <div class="trip-grid">
          {#each sec.trips as t (t.id)}<Postcard trip={t} kind={effectiveStatus(t, today)} />{/each}
        </div>
      </section>
    {/each}
  {/if}
</main>

<style>
  .home-head {
    position: relative;
    padding: calc(22px + var(--safe-top)) var(--safe-right) 6px var(--safe-left);
  }
  .home-head::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: var(--safe-top);
    height: 6px;
    background: var(--airmail);
  }
  .home-head-inner,
  main.home {
    max-width: 1200px;
    margin-left: auto;
    margin-right: auto;
  }
  .home-head-inner { display: flex; align-items: center; gap: 12px; padding: 0 max(14px, var(--safe-left)); }
  h1 {
    margin: 0;
    font-family: var(--font-serif);
    font-style: italic;
    font-weight: 500;
    font-size: var(--fs-2xl);
    line-height: 1;
    color: var(--brand-ink);
  }
  .home-kicker {
    margin-top: 5px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-weight: 500;
    line-height: 1.2;
    text-transform: uppercase;
    letter-spacing: 0.14em;
    color: var(--brand-blue);
  }
  main.home { padding-top: 16px; padding-bottom: calc(56px + var(--safe-bottom)); }
  @media (min-width: 768px) {
    .home-head-inner { padding: 0 28px; }
    main.home { padding-left: 28px; padding-right: 28px; }
    /* Keeps the tilted corner off the offline bar. */
    .featured { margin-top: 24px; }
  }

  /* One column on the phone, two on the tablet, three on the desktop. The gaps keep tilted postcards apart. */
  .trip-grid { display: grid; grid-template-columns: minmax(0, 1fr); align-items: start; gap: 22px; }
  @media (min-width: 768px) {
    .trip-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 34px 30px; }
  }
  @media (min-width: 1024px) {
    .trip-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  }

  .trip-section { margin-top: 30px; }
  .trip-section-title {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 0 14px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--muted);
    font-weight: 600;
  }
  .trip-section-title::after { content: ""; flex: 1; height: 1px; background: var(--border); }
  @media (min-width: 768px) {
    .trip-section { margin-top: 38px; }
    .trip-section-title { margin-bottom: 20px; }
  }

  .blank-postcard {
    display: grid;
    place-items: center;
    width: 144px;
    aspect-ratio: 3 / 2;
    margin: 0 auto 16px;
    border: 1.5px dashed color-mix(in srgb, var(--brand-ink) 45%, var(--brand-paper));
    border-radius: 3px;
    background: var(--brand-paper);
  }
  main.home em { color: var(--ink); }

  main.home .skeleton { height: auto; aspect-ratio: 3 / 2; border-radius: 3px; }
  .skeleton-featured { max-width: 560px; }
</style>
