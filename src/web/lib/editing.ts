import type { Day, Note, Stop, TripDoc } from "../../shared/trip.js";

export type UserInfo = { id: string; name: string };

/** "Antonio", or "Claude per Antonio" for MCP writes (`llm:<id>`). Unknown ids pass through. */
export function actorLabel(actor: string, users: UserInfo[]): string {
  const name = (id: string) => users.find((u) => u.id === id)?.name ?? id;
  return actor.startsWith("llm:") ? `Claude per ${name(actor.slice(4))}` : name(actor);
}

const MONTHS = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];

/** "16 dic 2026, 14:30" in the given (default: local) time zone. */
export function formatWhen(iso: string, timeZone?: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${Number(p.day)} ${MONTHS[Number(p.month) - 1]} ${p.year}, ${p.hour}:${p.minute}`;
}

/** The oldest revision is the creation one and cannot be restored. */
export function isRestorable(all: { id: number }[], rev: { id: number }): boolean {
  return all.some((r) => r.id < rev.id);
}

export const deleteMessage = (title: string) => `Eliminare «${title}»? Potrai ripristinarla da Modifiche.`;
/** True when the edit form differs from the stop; same normalisation as saving. */
export function editDirty(
  stop: Pick<Stop, "title" | "startTime" | "endTime" | "timeLabel">,
  dayId: string,
  f: { title: string; start: string; end: string; label: string; day: string },
): boolean {
  return (
    f.title.trim() !== stop.title ||
    (f.start || null) !== stop.startTime ||
    (f.end || null) !== stop.endTime ||
    (f.label.trim() || null) !== stop.timeLabel ||
    f.day !== dayId
  );
}

/**
 * State of the stop detail that must survive the switch between desktop panel and phone sheet:
 * the edit form (field names match `editDirty`) and the note being written.
 */
export type StopDraft = {
  editing: boolean;
  title: string;
  start: string;
  end: string;
  label: string;
  day: string;
  note: string;
  /** Errors shown next to the edit form, the delete button and the note form. */
  editError: string;
  deleteError: string;
  noteError: string;
};

export function emptyDraft(): StopDraft {
  return { editing: false, title: "", start: "", end: "", label: "", day: "", note: "", editError: "", deleteError: "", noteError: "" };
}

/** The edit form filled from the stop, as "Modifica" opens it (the note being written stays). */
export function draftFrom(stop: Pick<Stop, "title" | "startTime" | "endTime" | "timeLabel">, dayId: string, note = ""): StopDraft {
  return {
    ...emptyDraft(),
    editing: true,
    title: stop.title,
    start: stop.startTime ?? "",
    end: stop.endTime ?? "",
    label: stop.timeLabel ?? "",
    day: dayId,
    note,
  };
}

/**
 * What a request to leave the open stop (close, another stop, another page) does: wait while a
 * write is in flight (its result belongs to this stop), confirm when the edit form has unsaved
 * changes, otherwise go at once.
 */
export function leaveDecision(busy: boolean, unsaved: boolean): "wait" | "confirm" | "go" {
  if (busy) return "wait";
  return unsaved ? "confirm" : "go";
}

/** Closing the detail (or leaving this stop) needs a confirmation: the edit form is open and changed. */
export function needsLeaveConfirm(
  stop: Pick<Stop, "title" | "startTime" | "endTime" | "timeLabel"> | undefined,
  dayId: string,
  draft: StopDraft,
): boolean {
  return !!stop && draft.editing && editDirty(stop, dayId, draft);
}

export const LEAVE_MESSAGE = "Uscire senza salvare le modifiche?";
export const LEAVE_CONFIRM = "Esci senza salvare";

export const restoreMessage = (summary: string) => `Annullare la modifica «${summary}»? Il piano tornerà com'era prima.`;

/** Title stays the trip title; a done trip's diary section gets a secondary "Diario di viaggio" line. */
export function heroHeading(trip: { title: string; status: string }, section: string): { title: string; eyebrowOverride: string | null } {
  return { title: trip.title, eyebrowOverride: trip.status === "done" && section === "diary" ? "Diario di viaggio" : null };
}

/** Italian error when both times are set and the end comes before the start, else null. */
export function checkStopTimes(start: string, end: string): string | null {
  return start && end && end < start ? "L'orario di fine è prima dell'inizio" : null;
}

export function sameOrder(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Target day's stop ids with the moved stop appended (setDayStops payload). */
export function moveToDayIds(days: { id: string; stops: { id: string }[] }[], targetDayId: string, stopId: string): string[] {
  const ids = (days.find((d) => d.id === targetDayId)?.stops ?? []).map((s) => s.id).filter((id) => id !== stopId);
  return [...ids, stopId];
}

/** Notes of one stop (or trip-level notes when null), oldest first. */
export function stopNotes(notes: Note[], stopId: string | null): Note[] {
  return notes.filter((n) => n.stopId === stopId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export type DiaryEntry = { stop: Stop; done: boolean; notes: Note[] };
export type DiaryDay = { day: Day; entries: DiaryEntry[] };

/** Per day: stops that are checked or carry notes; days with none are omitted. */
export function diaryDays(trip: Pick<TripDoc, "days" | "checks" | "notes">): DiaryDay[] {
  const done = new Set(trip.checks.map((c) => c.stopId));
  return trip.days
    .map((day) => ({
      day,
      entries: day.stops
        .map((stop) => ({ stop, done: done.has(stop.id), notes: stopNotes(trip.notes, stop.id) }))
        .filter((e) => e.done || e.notes.length > 0),
    }))
    .filter((d) => d.entries.length > 0);
}

/**
 * The day with its stops in the given id order (the in-progress reorder).
 * Unknown and repeated ids (drag placeholders) are skipped; stops missing from
 * `ids` keep their place at the end so the map never loses a marker.
 */
export function withStopOrder<S extends { id: string }>(day: { stops: S[] }, ids: string[]): S[] {
  const byId = new Map(day.stops.map((s) => [s.id, s]));
  const out: S[] = [];
  for (const id of ids) {
    const s = byId.get(id);
    if (s) {
      out.push(s);
      byId.delete(id);
    }
  }
  return [...out, ...byId.values()];
}
