<script lang="ts">
  import { onMount } from "svelte";
  import { api, type TripSummary } from "../lib/api.js";
  import { formatDateRange } from "../lib/format.js";
  import { toHash } from "../lib/router.js";
  import { applyTheme } from "../lib/theme.js";
  import type { TripPlan } from "../../shared/trip.js";

  // The list endpoint carries no theme, so each card fetches its trip to colour itself.
  let themes: Record<string, TripPlan["theme"]> = $state({});
  function themed(el: HTMLElement, theme: TripPlan["theme"] | undefined) {
    if (theme) applyTheme(el, theme);
    return { update: (t: TripPlan["theme"] | undefined) => t && applyTheme(el, t) };
  }

  let trips: TripSummary[] | null = $state(null);
  let error = $state("");

  onMount(async () => {
    try {
      trips = await api.trips();
      for (const t of trips) {
        api
          .trip(t.id)
          .then((doc) => (themes[t.id] = doc.theme))
          .catch(() => {});
      }
    } catch (e) {
      error = e instanceof Error ? e.message : "Errore di rete, riprova";
    }
  });

  const SECTIONS: { title: string; status: TripSummary["status"] }[] = [
    { title: "In corso", status: "ongoing" },
    { title: "Prossimi", status: "planned" },
    { title: "Passati", status: "done" },
    { title: "Idee", status: "idea" },
  ];
</script>

<div class="list-head"><h1>I nostri viaggi</h1></div>
<main>
  {#if error}
    <p class="empty-note">{error}</p>
  {:else if trips === null}
    <p class="empty-note">Caricamento…</p>
  {:else if trips.length === 0}
    <p class="empty-note">Nessun viaggio ancora.</p>
  {:else}
    {#each SECTIONS as sec (sec.status)}
      {@const list = trips.filter((t) => t.status === sec.status)}
      {#if list.length}
        <div class="trip-section-title">{sec.title}</div>
        <div class="card-grid">
          {#each list as t (t.id)}
            <a class="trip-card" use:themed={themes[t.id]} href={toHash({ name: "trip", tripId: t.id, section: "info" })}>
              <h3>{t.title}</h3>
              <div class="trip-dest">{t.destination}</div>
              <div class="trip-dates">{formatDateRange(t.startDate, t.endDate)}</div>
            </a>
          {/each}
        </div>
      {/if}
    {/each}
  {/if}
</main>
