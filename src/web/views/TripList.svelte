<script lang="ts">
  import { untrack } from "svelte";
  import { ApiError, errorMessage, type TripSummary } from "../lib/api.js";
  import { sync } from "../lib/offline.js";
  import { formatDateRange } from "../lib/format.js";
  import { featuredTrip, localISODate, tripSections } from "../lib/home.js";
  import { toHash } from "../lib/router.js";
  import { themed } from "../lib/theme.js";
  import OfflineBar from "../components/OfflineBar.svelte";
  import MotifIcon from "../components/MotifIcon.svelte";
  import StateBox from "../components/StateBox.svelte";
  import TripCard from "../components/TripCard.svelte";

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
    <div class="home-kicker">Antonio &amp; Francesca</div>
    <h1>I nostri viaggi</h1>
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
    <div class="skeleton skeleton-featured" aria-hidden="true"></div>
    <div class="trip-grid" aria-hidden="true">
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
    </div>
  {:else if trips.length === 0}
    <StateBox title="Ancora nessun viaggio">
      {#snippet icon()}<MotifIcon name="compass" size="56" strokeWidth={1.3} class="empty-icon" />{/snippet}
      <p>
        I viaggi si creano chiedendo a Claude. Per esempio: <em>«Crea un viaggio a Lisbona dal 22 al 25 aprile, con le
        tappe di ogni giorno, il cibo tipico e le prenotazioni»</em>.
      </p>
      <p>Appena Claude lo salva, il viaggio compare qui con i colori del posto.</p>
    </StateBox>
  {:else}
    {#if featured}
      {@const t = featured.trip}
      <!-- An ongoing trip opens on today's day (or Info outside its days); any other on Info & prenotazioni. -->
      <a
        class="featured-card"
        class:ongoing={featured.kind === "ongoing"}
        use:themed={t.theme}
        href={toHash({ name: "trip", tripId: t.id, section: featured.kind === "ongoing" ? "today" : "info" })}
      >
        <span class="fc-art">
          <span class="fc-stripe" aria-hidden="true"></span>
          <MotifIcon name={t.theme?.motif} class="fc-watermark" size="200" strokeWidth={1.1} />
          <span class="fc-dates">{formatDateRange(t.startDate, t.endDate)}</span>
          <span class="fc-title">{t.title}</span>
          <span class="fc-dest">{t.destination}</span>
        </span>
        <span class="fc-side">
          <span class="fc-badge">{featured.label}</span>
          {#if t.theme?.eyebrow}<span class="fc-eyebrow">{t.theme.eyebrow}</span>{/if}
          <span class="fc-cta">Apri il viaggio <span aria-hidden="true">→</span></span>
        </span>
      </a>
    {/if}
    {#each sections as sec (sec.status)}
      <section class="trip-section" aria-labelledby={`sec-${sec.status}`}>
        <h2 class="trip-section-title" id={`sec-${sec.status}`}>{sec.title}</h2>
        <div class="trip-grid">
          {#each sec.trips as t (t.id)}<TripCard trip={t} past={sec.status === "done"} />{/each}
        </div>
      </section>
    {/each}
  {/if}
</main>

<style>
  .home-head {
    position: relative;
    padding: calc(28px + var(--safe-top)) var(--safe-right) 6px var(--safe-left);
  }
  .home-head::before {
    content: "";
    position: absolute;
    left: 0;
    right: 0;
    top: 0;
    height: calc(4px + var(--safe-top));
    background: var(--stripe);
  }
  .home-head-inner,
  main.home {
    max-width: 1200px;
    margin-left: auto;
    margin-right: auto;
  }
  .home-head-inner { padding: 0 max(14px, var(--safe-left)); }
  .home-kicker {
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
  }
  h1 {
    margin: 2px 0 0;
    font-family: var(--font-display);
    font-size: clamp(1.9rem, 6vw, 2.6rem);
    line-height: 1.1;
    color: var(--ink);
    letter-spacing: -0.01em;
  }
  main.home { padding-top: 16px; padding-bottom: calc(56px + var(--safe-bottom)); }
  @media (min-width: 768px) {
    .home-head-inner { padding: 0 28px; }
    main.home { padding-left: 28px; padding-right: 28px; }
  }

  /* One column on the phone, two on the tablet, three on the desktop. */
  .trip-grid { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; }
  @media (min-width: 768px) {
    .trip-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (min-width: 1024px) {
    .trip-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
  }

  .trip-section { margin-top: 26px; }
  .trip-section-title {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 0 12px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--muted);
    font-weight: 600;
  }
  .trip-section-title::after { content: ""; flex: 1; height: 1px; background: var(--border); }

  /* Featured trip: ongoing or next, in its own colours. */
  .featured-card {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    overflow: hidden;
    border-radius: var(--r-lg);
    border: 1px solid var(--border);
    background: var(--card);
    color: var(--ink);
    text-decoration: none;
    box-shadow: 0 14px 34px -18px color-mix(in srgb, var(--c-primary-deep) 80%, transparent);
    transition: transform 0.18s ease;
  }
  .featured-card:hover { transform: translateY(-2px); }
  .featured-card:focus-visible { outline: 3px solid var(--c-primary-deep); outline-offset: 3px; }
  .fc-art {
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 22px 20px 18px;
    color: #f8f5ee;
    background: linear-gradient(150deg, color-mix(in srgb, var(--c-primary-deep) 72%, #000) 0%, var(--c-primary-deep) 55%, var(--c-primary) 130%);
  }
  .fc-stripe { position: absolute; left: 0; right: 0; top: 0; height: 6px; background: var(--stripe); }
  .featured-card :global(.fc-watermark) {
    position: absolute;
    right: -30px;
    bottom: -40px;
    opacity: 0.14;
    color: var(--c-accent-bright);
    pointer-events: none;
  }
  .fc-dates {
    position: relative;
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: color-mix(in srgb, var(--c-accent-bright) 60%, #fff);
  }
  .fc-title {
    position: relative;
    font-family: var(--font-display);
    font-size: clamp(1.9rem, 7vw, 2.6rem);
    line-height: 1.08;
    font-weight: 700;
    overflow-wrap: anywhere;
  }
  .fc-dest { position: relative; font-size: 1rem; color: rgba(248, 245, 238, 0.88); overflow-wrap: anywhere; }
  .fc-side {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 10px;
    padding: 14px 20px 18px;
  }
  .fc-badge {
    align-self: flex-start;
    padding: 4px 10px;
    border-radius: var(--r-pill);
    background: var(--c-accent);
    color: var(--c-on-accent);
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    font-weight: 600;
  }
  .featured-card.ongoing .fc-badge::before {
    content: "";
    display: inline-block;
    width: 7px;
    height: 7px;
    margin-right: 7px;
    border-radius: 50%;
    background: currentColor;
    vertical-align: 1px;
    animation: pulseDot 1.6s ease-in-out infinite;
  }
  @keyframes pulseDot { 50% { opacity: 0.35; } }
  .fc-eyebrow { color: var(--muted); font-size: var(--fs-md); overflow-wrap: anywhere; }
  .fc-cta {
    min-height: 44px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    padding: 0 18px;
    border-radius: var(--r-sm);
    background: var(--c-primary-deep);
    color: #fff;
    font-weight: 600;
    font-size: var(--fs-md);
  }
  @media (min-width: 768px) {
    .featured-card { grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr); }
    .fc-art { padding: 30px 32px 26px; min-height: 230px; justify-content: flex-end; }
    .featured-card :global(.fc-watermark) { width: 260px; height: 260px; right: -20px; bottom: -60px; }
    .fc-side { padding: 26px 32px; }
    .fc-cta { align-self: flex-start; }
  }

  main.home :global(.empty-icon) { margin-bottom: 8px; color: var(--c-primary); opacity: 0.7; }
  main.home em { color: var(--ink); }

  .trip-grid > :global(*) { min-width: 0; }
  .skeleton-featured { height: 210px; margin-bottom: 26px; }
  .trip-grid .skeleton-card { height: 150px; }
</style>
