<script lang="ts">
  import { renderRichText } from "../lib/richtext.js";
  import type { TripDoc } from "../../shared/trip.js";
  import { actorLabel, diaryDays, formatWhen, stopNotes, type UserInfo } from "../lib/editing.js";
  import { formatDayChip } from "../lib/format.js";

  let { trip, users }: { trip: TripDoc; users: UserInfo[] } = $props();
  const daysWith = $derived(diaryDays(trip));
  const tripNotes = $derived(stopNotes(trip.notes, null));
</script>

<div class="diary readable">
  <div class="section-head phone-sr">
    <div class="section-kicker">Viaggio</div>
    <h2>Diario</h2>
    <p>Le tappe spuntate e le note scritte durante il viaggio, giorno per giorno.</p>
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
</div>

<style>
  .diary-day { margin-bottom: 24px; }
  .diary-day h3 {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0 0 10px;
    font-family: var(--font-mono);
    font-size: var(--fs-xs);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--c-accent-ink);
  }
  .diary-day h3::after { content: ""; flex: 1; height: 1px; background: var(--border); }
  .diary-entry {
    margin-bottom: 8px;
    padding: 12px 14px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
  }
  .diary-entry h4 {
    margin: 0 0 4px;
    font-family: var(--font-display);
    font-size: 1.02rem;
    color: var(--c-primary-deep);
    overflow-wrap: anywhere;
  }
  .diary-entry :global(.note-item:last-child) { margin-bottom: 0; }
  .diary-pending { color: var(--muted); font-family: var(--font-mono); font-size: var(--fs-2xs); }
</style>
