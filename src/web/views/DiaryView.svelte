<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { TripDoc } from "../../shared/trip.js";
  import { actorLabel, diaryDays, formatWhen, stopNotes, type UserInfo } from "../lib/editing.js";
  import { formatDayChip } from "../lib/format.js";

  let { trip, users }: { trip: TripDoc; users: UserInfo[] } = $props();
  const daysWith = $derived(diaryDays(trip));
  const tripNotes = $derived(stopNotes(trip.notes, null));
</script>

<div class="section-head">
  <div class="section-kicker">Ricordi</div>
  <h2>Diario</h2>
</div>

{#if tripNotes.length > 0}
  <div class="diary-day">
    <h3>Note del viaggio</h3>
    {#each tripNotes as n (n.id)}
      <div class="note-item">
        <div class="note-meta">{actorLabel(n.author, users)} · {formatWhen(n.createdAt)}</div>
        {@html renderRichText(n.body)}
      </div>
    {/each}
  </div>
{/if}

{#each daysWith as { day, entries } (day.id)}
  <section class="diary-day">
    <h3>{formatDayChip(day)} · {day.title}</h3>
    {#each entries as { stop, done, notes } (stop.id)}
      <article class="diary-entry">
        <h4>{done ? "✓ " : ""}{stop.title}{#if !done} <span class="diary-pending">non spuntata</span>{/if}</h4>
        {#each notes as n (n.id)}
          <div class="note-item">
            <div class="note-meta">{actorLabel(n.author, users)} · {formatWhen(n.createdAt)}</div>
            {@html renderRichText(n.body)}
          </div>
        {/each}
      </article>
    {/each}
  </section>
{:else}
  {#if tripNotes.length === 0}<p class="empty-note">Ancora niente nel diario: spunta una tappa o scrivi una nota.</p>{/if}
{/each}
