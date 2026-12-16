<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { Booking, TripDoc } from "../../shared/trip.js";
  import { formatBookingWhen } from "../lib/format.js";

  let { trip }: { trip: TripDoc } = $props();

  const LOGISTICS: Booking["kind"][] = ["flight", "lodging", "transport"];
  const KIND_LABEL: Record<Booking["kind"], string> = {
    flight: "Volo",
    lodging: "Alloggio",
    transport: "Trasporti",
    ticket: "Biglietto",
    restaurant: "Ristorante",
    other: "Altro",
  };
  const STATUS: Record<Booking["status"], { label: string; cls: string }> = {
    booked: { label: "Prenotato", cls: "badge-booked" },
    walkin: { label: "Walk-in", cls: "badge-walkin" },
    todo: { label: "Da prenotare", cls: "badge-tag" },
  };
  const byTime = (a: Booking, b: Booking) => (a.startsAt ?? "9999").localeCompare(b.startsAt ?? "9999");
  const logistics = $derived(trip.bookings.filter((b) => LOGISTICS.includes(b.kind)).sort(byTime));
  const agenda = $derived(trip.bookings.filter((b) => !LOGISTICS.includes(b.kind)).sort(byTime));
</script>

{#snippet card(b: Booking)}
  {@const st = STATUS[b.status]}
  {@const when = formatBookingWhen(b.startsAt)}
  <article class="editorial-card">
    <div class="editorial-body">
      <span class={st.cls} style="align-self:flex-start;">{st.label} · {KIND_LABEL[b.kind]}</span>
      <h3>{b.title}</h3>
      {#if when}<span class="badge-time" style="align-self:flex-start;">{when}</span>{/if}
      {#if b.details}<p>{@html renderRichText(b.details)}</p>{/if}
      {#if b.planB}<div class="piano-b"><strong>Piano B:</strong> {@html renderRichText(b.planB)}</div>{/if}
    </div>
  </article>
{/snippet}

<div class="section-head">
  <div class="section-kicker">Riepilogo operativo</div>
  <h2>Info &amp; Prenotazioni</h2>
  {#if trip.homeBase}<p>Base: {trip.homeBase.name}</p>{/if}
</div>
{#if trip.bookings.length === 0}
  <p class="empty-note">Nessuna prenotazione registrata.</p>
{/if}
{#if logistics.length}
  <div class="card-grid" style="margin-bottom:16px;">
    {#each logistics as b (b.id)}{@render card(b)}{/each}
  </div>
{/if}
{#if agenda.length}
  <div class="section-head">
    <div class="section-kicker">Agenda</div>
    <h2>Prenotazioni &amp; Cene</h2>
  </div>
  <div class="card-grid">
    {#each agenda as b (b.id)}{@render card(b)}{/each}
  </div>
{/if}
