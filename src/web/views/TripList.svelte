<script lang="ts">
  import { onMount } from "svelte";
  import { api, type TripSummary } from "../lib/api.js";
  import { formatDateRange } from "../lib/format.js";
  import { featuredTrip, localISODate, tripSections } from "../lib/home.js";
  import { toHash } from "../lib/router.js";
  import { themed } from "../lib/theme.js";
  import MotifIcon from "../components/MotifIcon.svelte";
  import TripCard from "../components/TripCard.svelte";

  let trips: TripSummary[] | null = $state(null);
  let error = $state("");

  async function load() {
    error = "";
    trips = null;
    try {
      trips = await api.trips();
    } catch (e) {
      error = e instanceof Error ? e.message : "Errore di rete, riprova";
    }
  }
  onMount(load);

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
  {#if error}
    <div class="state-box" role="alert">
      <h2>Impossibile caricare i viaggi</h2>
      <p>{error}</p>
      <button type="button" class="btn-primary" onclick={load}>Riprova</button>
    </div>
  {:else if trips === null}
    <p class="visually-hidden" role="status">Caricamento dei viaggi…</p>
    <div class="skeleton skeleton-featured" aria-hidden="true"></div>
    <div class="card-grid" aria-hidden="true">
      <div class="skeleton skeleton-card"></div>
      <div class="skeleton skeleton-card"></div>
    </div>
  {:else if trips.length === 0}
    <div class="state-box empty-state">
      <MotifIcon name="compass" size="56" strokeWidth={1.3} class="state-icon" />
      <h2>Ancora nessun viaggio</h2>
      <p>
        I viaggi si creano chiedendo a Claude. Per esempio: <em>«Crea un viaggio a Lisbona dal 22 al 25 aprile, con le
        tappe di ogni giorno, il cibo tipico e le prenotazioni»</em>.
      </p>
      <p>Appena Claude lo salva, il viaggio compare qui con i colori del posto.</p>
    </div>
  {:else}
    {#if featured}
      {@const t = featured.trip}
      <a class="featured-card" class:ongoing={featured.kind === "ongoing"} use:themed={t.theme} href={toHash({ name: "trip", tripId: t.id, section: "info" })}>
        <span class="featured-stripe" aria-hidden="true"></span>
        <MotifIcon name={t.theme?.motif} class="featured-watermark" size="200" strokeWidth={1.1} />
        <span class="featured-badge">{featured.label}</span>
        <h2>{t.title}</h2>
        <span class="featured-dest">{t.destination}</span>
        <span class="featured-dates">{formatDateRange(t.startDate, t.endDate)}</span>
        <span class="featured-cta">Apri la guida <span aria-hidden="true">→</span></span>
      </a>
    {/if}
    {#each sections as sec (sec.status)}
      <section class="trip-section" aria-labelledby={`sec-${sec.status}`}>
        <h2 class="trip-section-title" id={`sec-${sec.status}`}>{sec.title}</h2>
        <div class="card-grid">
          {#each sec.trips as t (t.id)}<TripCard trip={t} />{/each}
        </div>
      </section>
    {/each}
  {/if}
</main>
