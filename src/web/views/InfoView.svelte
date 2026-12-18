<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { Booking, Stop, TripDoc } from "../../shared/trip.js";
  import { formatBookingWhen } from "../lib/format.js";
  import Badge from "../components/Badge.svelte";
  import SectionHead from "../components/SectionHead.svelte";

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
  const STATUS: Record<Booking["status"], { label: string; badge: Stop["badgeType"] }> = {
    booked: { label: "Prenotato", badge: "booked" },
    walkin: { label: "Walk-in", badge: "walkin" },
    todo: { label: "Da prenotare", badge: "tag" },
  };
  const byTime = (a: Booking, b: Booking) => (a.startsAt ?? "9999").localeCompare(b.startsAt ?? "9999");
  const logistics = $derived(trip.bookings.filter((b) => LOGISTICS.includes(b.kind)).sort(byTime));
  const agenda = $derived(trip.bookings.filter((b) => !LOGISTICS.includes(b.kind)).sort(byTime));
</script>

{#snippet row(b: Booking)}
  {@const st = STATUS[b.status]}
  {@const when = formatBookingWhen(b.startsAt).split(" · ")}
  <article class="booking">
    <div class="b-when">
      {#if when[0]}<span>{when[0]}</span>{#if when[1]}<span class="b-time">{when[1]}</span>{/if}{:else}<span class="b-nodate">Senza data</span>{/if}
    </div>
    <div class="b-badge"><Badge type={st.badge}>{st.label} · {KIND_LABEL[b.kind]}</Badge></div>
    <div class="b-main">
      <h4>{b.title}</h4>
      {#if b.details}<p>{@html renderRichText(b.details)}</p>{/if}
      {#if b.planB}<div class="piano-b"><strong>Piano B:</strong> {@html renderRichText(b.planB)}</div>{/if}
    </div>
  </article>
{/snippet}

<div class="info readable">
  <SectionHead kicker="Viaggio" title="Info & prenotazioni" inTopBar />

  <!-- The trip intro and the theme eyebrow live here since the compact header dropped them. -->
  {#if trip.theme.eyebrow || trip.intro || trip.homeBase}
    <section class="intro" aria-label="Il viaggio">
      {#if trip.theme.eyebrow}<p class="intro-eyebrow">{trip.theme.eyebrow}</p>{/if}
      {#if trip.intro}<p class="intro-text">{@html renderRichText(trip.intro)}</p>{/if}
      {#if trip.homeBase}<p class="intro-base"><strong>Base</strong> {trip.homeBase.name}</p>{/if}
    </section>
  {/if}

  {#if trip.bookings.length === 0}
    <p class="empty-note">Nessuna prenotazione registrata.</p>
  {/if}
  {#if logistics.length}
    <h3 class="group-title">Viaggio e alloggio</h3>
    {#each logistics as b (b.id)}{@render row(b)}{/each}
  {/if}
  {#if agenda.length}
    <h3 class="group-title">Prenotazioni &amp; cene</h3>
    {#each agenda as b (b.id)}{@render row(b)}{/each}
  {/if}
</div>

<style>
  .intro {
    position: relative;
    overflow: hidden;
    margin-bottom: 8px;
    padding: 18px 18px 16px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .intro::before { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 4px; background: var(--stripe); }
  .intro p { margin: 0; }
  .intro-eyebrow {
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--c-accent-ink);
  }
  .intro .intro-text {
    margin-top: 6px;
    font-family: var(--font-display);
    font-size: var(--fs-lg);
    line-height: 1.45;
    color: var(--c-primary-deep);
  }
  .intro .intro-base { margin-top: 10px; font-size: var(--fs-sm); color: var(--muted); }
  .intro-base strong {
    margin-right: 6px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--c-primary-deep);
  }

  .group-title {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 24px 0 10px;
    font-family: var(--font-mono);
    font-size: var(--fs-2xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--muted);
  }
  .group-title::after { content: ""; flex: 1; height: 1px; background: var(--border); }

  /* Phone: date and status on one line, text below. Wider: date column, text, status. */
  .booking {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "when badge" "main main";
    gap: 6px 12px;
    align-items: start;
    margin-bottom: 10px;
    padding: 12px 14px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .b-when {
    grid-area: when;
    display: flex;
    gap: 8px;
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    font-weight: 600;
    color: var(--c-primary);
  }
  .b-time { color: var(--muted); }
  .b-nodate { color: var(--muted); font-weight: 500; }
  .b-badge { grid-area: badge; display: flex; white-space: nowrap; }
  .b-main { grid-area: main; min-width: 0; }
  .b-main h4 {
    margin: 0;
    font-family: var(--font-display);
    font-size: 1.05rem;
    line-height: 1.25;
    color: var(--c-primary-deep);
    overflow-wrap: anywhere;
  }
  .b-main p { margin: 4px 0 0; font-size: var(--fs-sm); color: var(--muted); }
  .piano-b { margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--border); font-size: 0.83rem; }
  .piano-b :global(strong) { color: var(--brick); }
  @media (min-width: 768px) {
    .booking {
      grid-template-columns: 76px minmax(0, 1fr) auto;
      grid-template-areas: "when main badge";
      gap: 16px;
      padding: 14px 16px;
    }
    .b-when { flex-direction: column; gap: 0; font-size: var(--fs-sm); }
  }
</style>
