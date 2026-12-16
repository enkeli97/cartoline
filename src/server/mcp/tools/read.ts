import { GuideEntry } from "../../../shared/trip.js";
import { listTrips } from "../../trips/plan-store.js";
import {
  Id, READ, TripId, defineTool, findDay, findStop, formatTime, requirePlan, type ToolContext,
} from "./common.js";

export function registerReadTools({ server, db }: ToolContext): void {
  defineTool(
    server,
    "list_trips",
    { description: "List all trips: id, title, destination, dates, status.", input: {}, annotations: READ },
    () =>
      listTrips(db).map(({ id, title, destination, startDate, endDate, status }) => ({
        id, title, destination, startDate, endDate, status,
      })),
  );

  defineTool(
    server,
    "get_trip_overview",
    {
      description:
        "Compact overview of one trip: title, dates, status, days with stop ids/titles/times (badgeType omitted when 'tag'), bookings (status omitted when 'booked'), guide counts. No long texts. Call this before any change; theme, home base, timezone and intro are in get_trip_settings.",
      input: { tripId: TripId },
      annotations: READ,
    },
    ({ tripId }) => {
      const p = requirePlan(db, tripId);
      const guideCounts = { food: 0, art: 0, history: 0, glossary: 0, tip: 0 };
      for (const g of p.guide) guideCounts[g.kind]++;
      return {
        id: p.id,
        title: p.title,
        destination: p.destination,
        dates: `${p.startDate}/${p.endDate}`,
        status: p.status,
        days: p.days.map((d) => ({
          id: d.id,
          date: d.date,
          title: d.title,
          stops: d.stops.map((s) => ({
            id: s.id,
            time: formatTime(s),
            title: s.title,
            badgeType: s.badgeType === "tag" ? undefined : s.badgeType,
          })),
        })),
        bookings: p.bookings.map((b) => ({
          id: b.id,
          kind: b.kind,
          title: b.title,
          startsAt: b.startsAt,
          status: b.status === "booked" ? undefined : b.status,
        })),
        guideCounts,
      };
    },
  );

  defineTool(
    server,
    "get_trip_settings",
    {
      description: "Trip settings: theme, home base, timezone and intro.",
      input: { tripId: TripId },
      annotations: READ,
    },
    ({ tripId }) => {
      const p = requirePlan(db, tripId);
      return { theme: p.theme, homeBase: p.homeBase, timezone: p.timezone, intro: p.intro };
    },
  );

  defineTool(
    server,
    "get_day",
    {
      description: "One day in full: intro, stops with all fields and their places (history, observe, curiosity, tips).",
      input: { tripId: TripId, dayId: Id },
      annotations: READ,
    },
    ({ tripId, dayId }) => findDay(requirePlan(db, tripId), dayId),
  );

  defineTool(
    server,
    "get_stop",
    {
      description: "One stop in full with its places and the id of its day.",
      input: { tripId: TripId, stopId: Id },
      annotations: READ,
    },
    ({ tripId, stopId }) => {
      const { day, stop } = findStop(requirePlan(db, tripId), stopId);
      return { dayId: day.id, ...stop };
    },
  );

  defineTool(
    server,
    "get_guide",
    {
      description: "Guide entries of one kind (food, art, history, glossary, tip) in full.",
      input: { tripId: TripId, kind: GuideEntry.shape.kind },
      annotations: READ,
    },
    ({ tripId, kind }) => requirePlan(db, tripId).guide.filter((g) => g.kind === kind),
  );
}
