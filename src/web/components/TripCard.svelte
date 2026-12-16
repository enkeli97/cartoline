<script lang="ts">
  import type { TripSummary } from "../lib/api.js";
  import { formatDateRange } from "../lib/format.js";
  import { toHash } from "../lib/router.js";
  import { themed } from "../lib/theme.js";
  import MotifIcon from "./MotifIcon.svelte";

  let { trip }: { trip: TripSummary } = $props();
</script>

<a class="trip-card" use:themed={trip.theme} href={toHash({ name: "trip", tripId: trip.id, section: "info" })}>
  <span class="trip-card-stripe" aria-hidden="true"></span>
  <MotifIcon name={trip.theme?.motif} class="trip-card-watermark" size="120" strokeWidth={1.2} />
  <span class="trip-card-icon" aria-hidden="true"><MotifIcon name={trip.theme?.motif} size="22" strokeWidth={1.9} /></span>
  <span class="trip-card-text">
    <h3>{trip.title}</h3>
    <span class="trip-dest">{trip.destination}</span>
    <span class="trip-dates">{formatDateRange(trip.startDate, trip.endDate)}</span>
  </span>
</a>
