import { z } from "zod";
import { Booking, GuideEntry, Stop, type Place, type TripPlan } from "../../../shared/trip.js";
import { NotFoundError } from "../../errors.js";
import { addNote } from "../../trips/diary.js";
import { deleteStop, editStop, setDayStops, type StopPatch } from "../../trips/edits.js";
import { changePlan } from "../../trips/revisions.js";
import {
  DESTRUCTIVE, Extra, HHMMInput, Id, Lat, Lng, LocalDateOrDateTimeInput, LongText, PageTitle, Position, Summary, Title, TripId,
  WRITE, checkTimes, defineTool, findDay, findStop, insertAt, llmActor, planIds, requirePlan, type ToolContext,
} from "./common.js";
import { idGen } from "../ids.js";

const Text = LongText;

const PlaceInput = z.object({
  name: Title,
  wiki: PageTitle.optional().describe("Wikipedia page title, not a URL"),
  commons: PageTitle.optional().describe("Wikimedia Commons file title, e.g. File:Foo.jpg"),
  history: Text.describe("Storia"),
  observe: Text.describe("Cosa osservare"),
  curiosity: Text.describe("Curiosità"),
  tips: Text.describe("Consigli"),
});

/** Keys whose value was given (undefined means "keep"). */
function defined<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}

function requireBooking(plan: TripPlan, bookingId: string) {
  const b = plan.bookings.find((x) => x.id === bookingId);
  if (!b) throw new NotFoundError("Prenotazione non trovata");
  return b;
}

function requireEntry(plan: TripPlan, entryId: string) {
  const g = plan.guide.find((x) => x.id === entryId);
  if (!g) throw new NotFoundError("Voce della guida non trovata");
  return g;
}

export function registerContentTools(ctx: ToolContext): void {
  const { db, actor } = ctx;
  const who = llmActor(actor);

  defineTool(
    ctx,
    "upsert_stop",
    {
      description:
        "Create a stop in dayId (omit stopId) or update one. `summary` is the revision summary; the stop's own text is `summary_text`. " +
        "title, lat and lng are required and always overwritten on update (read the stop first with get_stop). " +
        "Omitted optional fields keep their value on update; null clears them. position (0-based) places the stop in dayId; " +
        "an existing stop given with another dayId moves there.",
      input: {
        summary: Summary,
        tripId: TripId,
        dayId: Id,
        stopId: Id.optional(),
        position: Position.optional(),
        title: Title,
        startTime: HHMMInput.nullable().optional(),
        endTime: HHMMInput.nullable().optional(),
        timeLabel: z.string().max(100).nullable().optional(),
        lat: Lat,
        lng: Lng,
        summary_text: z.string().max(2000).optional().describe("Short description of the stop"),
        wiki: PageTitle.nullable().optional().describe("Wikipedia page title, not a URL"),
        commons: PageTitle.nullable().optional().describe("Commons file title, e.g. File:Foo.jpg"),
        badge: z.string().max(100).nullable().optional().describe("Short badge text, e.g. 'Prenotato 10:00'"),
        badgeType: Stop.shape.badgeType.optional(),
        bookingId: Id.nullable().optional(),
      },
      annotations: WRITE,
    },
    ({ summary, tripId, dayId, stopId, position, summary_text, ...fields }) => {
      let id = stopId ?? "";
      changePlan(db, tripId, who, summary, (p) => {
        findDay(p, dayId);
        let base: Stop;
        let fromDay: string | null = null;
        if (stopId) {
          const found = findStop(p, stopId);
          base = found.stop;
          fromDay = found.day.id;
        } else {
          id = idGen(p.slug, planIds(p))();
          base = {
            id, startTime: null, endTime: null, timeLabel: null, title: "", summary: "", lat: 0, lng: 0,
            wiki: null, commons: null, badge: null, badgeType: "tag", bookingId: null, places: [],
          };
        }
        if (fields.bookingId) requireBooking(p, fields.bookingId);
        const stop: Stop = { ...base, ...defined(fields), ...defined({ summary: summary_text }) };
        checkTimes(stop);
        if (fromDay === dayId && position === undefined) {
          return { ...p, days: p.days.map((d) => ({ ...d, stops: d.stops.map((s) => (s.id === id ? stop : s)) })) };
        }
        return {
          ...p,
          days: p.days.map((d) => {
            const rest = d.stops.filter((s) => s.id !== id);
            return { ...d, stops: d.id === dayId ? insertAt(rest, stop, position) : rest };
          }),
        };
      });
      return { stopId: id };
    },
  );

  defineTool(
    ctx,
    "delete_stop",
    {
      description:
        "Delete a stop and its places. Diary notes and checks of the stop are kept (they are not part of the plan).",
      input: { summary: Summary, tripId: TripId, stopId: Id },
      annotations: DESTRUCTIVE,
    },
    ({ summary, tripId, stopId }) => {
      changePlan(db, tripId, who, summary, (p) => deleteStop(p, stopId));
      return { ok: true };
    },
  );

  defineTool(
    ctx,
    "move_stop",
    {
      description: "Move a stop to another day and/or position (0-based, default end), optionally changing its times.",
      input: {
        summary: Summary,
        tripId: TripId,
        stopId: Id,
        toDayId: Id,
        position: Position.optional(),
        startTime: HHMMInput.nullable().optional(),
        endTime: HHMMInput.nullable().optional(),
      },
      annotations: WRITE,
    },
    ({ summary, tripId, stopId, toDayId, position, startTime, endTime }) => {
      let finalPosition = 0;
      changePlan(db, tripId, who, summary, (p) => {
        findStop(p, stopId);
        const target = findDay(p, toDayId);
        const order = insertAt(target.stops.map((s) => s.id).filter((s) => s !== stopId), stopId, position);
        finalPosition = order.indexOf(stopId);
        let next = setDayStops(p, toDayId, order);
        const patch: StopPatch = defined({ startTime, endTime });
        if (Object.keys(patch).length > 0) next = editStop(next, stopId, patch);
        checkTimes(findStop(next, stopId).stop);
        return next;
      });
      return { dayId: toDayId, position: finalPosition };
    },
  );

  defineTool(
    ctx,
    "set_places",
    {
      description:
        "Replace all places of a stop. Each place: name, optional wiki/commons titles, and four concise Italian texts: " +
        "history (Storia), observe (Cosa osservare), curiosity (Curiosità), tips (Consigli). New ids are returned.",
      input: { summary: Summary, tripId: TripId, stopId: Id, places: z.array(PlaceInput).max(20) },
      annotations: WRITE,
    },
    ({ summary, tripId, stopId, places }) => {
      let placeIds: string[] = [];
      changePlan(db, tripId, who, summary, (p) => {
        findStop(p, stopId);
        const gen = idGen(p.slug, planIds(p));
        const next: Place[] = places.map((pl) => ({ ...pl, id: gen(), wiki: pl.wiki ?? null, commons: pl.commons ?? null }));
        placeIds = next.map((pl) => pl.id);
        return {
          ...p,
          days: p.days.map((d) => ({ ...d, stops: d.stops.map((s) => (s.id === stopId ? { ...s, places: next } : s)) })),
        };
      });
      return { placeIds };
    },
  );

  defineTool(
    ctx,
    "upsert_guide_entry",
    {
      description:
        "Create (omit entryId) or update a guide entry of kind food, art, history, glossary or tip. Omitted optional fields keep their value.",
      input: {
        summary: Summary,
        tripId: TripId,
        entryId: Id.optional(),
        kind: GuideEntry.shape.kind,
        title: Title,
        category: z.string().max(100).nullable().optional(),
        body: LongText,
        wiki: PageTitle.nullable().optional(),
        commons: PageTitle.nullable().optional(),
        extra: Extra.optional().describe("Kind-specific extra fields (JSON, depth ≤ 3, strings ≤ 5000 chars)"),
      },
      annotations: WRITE,
    },
    ({ summary, tripId, entryId, ...fields }) => {
      let id = entryId ?? "";
      changePlan(db, tripId, who, summary, (p) => {
        if (entryId) {
          const old = requireEntry(p, entryId);
          const entry = { ...old, ...defined(fields) };
          return { ...p, guide: p.guide.map((g) => (g.id === entryId ? entry : g)) };
        }
        id = idGen(p.slug, planIds(p))();
        const entry: GuideEntry = {
          id, kind: fields.kind, title: fields.title, category: fields.category ?? null, body: fields.body,
          wiki: fields.wiki ?? null, commons: fields.commons ?? null, extra: fields.extra ?? {},
        };
        return { ...p, guide: [...p.guide, entry] };
      });
      return { entryId: id };
    },
  );

  defineTool(
    ctx,
    "delete_guide_entry",
    {
      description: "Delete a guide entry.",
      input: { summary: Summary, tripId: TripId, entryId: Id },
      annotations: DESTRUCTIVE,
    },
    ({ summary, tripId, entryId }) => {
      changePlan(db, tripId, who, summary, (p) => {
        requireEntry(p, entryId);
        return { ...p, guide: p.guide.filter((g) => g.id !== entryId) };
      });
      return { ok: true };
    },
  );

  defineTool(
    ctx,
    "upsert_booking",
    {
      description:
        "Create (omit bookingId) or update a booking (flight, lodging, transport, ticket, restaurant, other). " +
        "Link it to a stop with upsert_stop bookingId. Omitted optional fields keep their value.",
      input: {
        summary: Summary,
        tripId: TripId,
        bookingId: Id.optional(),
        kind: Booking.shape.kind,
        title: Title,
        startsAt: LocalDateOrDateTimeInput.nullable().optional(),
        endsAt: LocalDateOrDateTimeInput.nullable().optional(),
        status: Booking.shape.status,
        details: LongText.optional(),
        planB: z.string().max(2000).nullable().optional(),
      },
      annotations: WRITE,
    },
    ({ summary, tripId, bookingId, ...fields }) => {
      let id = bookingId ?? "";
      changePlan(db, tripId, who, summary, (p) => {
        if (bookingId) {
          const old = requireBooking(p, bookingId);
          const booking = { ...old, ...defined(fields) };
          return { ...p, bookings: p.bookings.map((b) => (b.id === bookingId ? booking : b)) };
        }
        id = idGen(p.slug, planIds(p))();
        const booking: Booking = {
          id, kind: fields.kind, title: fields.title, startsAt: fields.startsAt ?? null, endsAt: fields.endsAt ?? null,
          status: fields.status, details: fields.details ?? "", planB: fields.planB ?? null,
        };
        return { ...p, bookings: [...p.bookings, booking] };
      });
      return { bookingId: id };
    },
  );

  defineTool(
    ctx,
    "delete_booking",
    {
      description: "Delete a booking; stops linked to it lose the link.",
      input: { summary: Summary, tripId: TripId, bookingId: Id },
      annotations: DESTRUCTIVE,
    },
    ({ summary, tripId, bookingId }) => {
      changePlan(db, tripId, who, summary, (p) => {
        requireBooking(p, bookingId);
        return {
          ...p,
          bookings: p.bookings.filter((b) => b.id !== bookingId),
          days: p.days.map((d) => ({
            ...d,
            stops: d.stops.map((s) => (s.bookingId === bookingId ? { ...s, bookingId: null } : s)),
          })),
        };
      });
      return { ok: true };
    },
  );

  defineTool(
    ctx,
    "add_note",
    {
      description: "Add a diary note to the trip or to one of its stops. Notes are not part of the plan: no revision, no summary.",
      input: { tripId: TripId, stopId: Id.optional(), body: z.string().trim().min(1).max(2000) },
      annotations: WRITE,
      revisions: false,
    },
    ({ tripId, stopId, body }) => {
      const plan = requirePlan(db, tripId);
      if (stopId) findStop(plan, stopId);
      const note = addNote(db, tripId, { stopId: stopId ?? null, author: who, body });
      return { noteId: note.id };
    },
  );
}
