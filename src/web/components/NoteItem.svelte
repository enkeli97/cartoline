<script lang="ts">
  import type { Note } from "../../shared/trip.js";
  import { actorLabel, formatWhen, type UserInfo } from "../lib/editing.js";
  import { renderRichText } from "../lib/richtext.js";

  let { note, users }: { note: Note; users: UserInfo[] } = $props();
</script>

<div class="note-item">
  <div class="note-meta">{actorLabel(note.author, users)} · {formatWhen(note.createdAt)}</div>
  {@html renderRichText(note.body)}
</div>

<style>
  .note-item {
    margin-bottom: 8px;
    padding: 9px 12px;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: 10px;
    font-size: 0.9rem;
  }
  .note-meta {
    margin-bottom: 3px;
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--muted);
  }
</style>
