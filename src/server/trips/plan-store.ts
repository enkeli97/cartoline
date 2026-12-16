import { asc, desc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { bookings, days, guideEntries, places, stops, trips } from "../db/schema.js";
import { TripPlan } from "../../shared/trip.js";

/** Run fn inside the current transaction if one is open, else in a new one. Synchronous. */
export function inTx<T>(db: Db, fn: () => T): T {
  if (db.$client.inTransaction) return fn();
  return db.transaction(() => fn());
}

export function savePlan(db: Db, input: TripPlan): void {
  const plan = TripPlan.parse(input);
  inTx(db, () => {
    const now = new Date().toISOString();
    const row = {
      slug: plan.slug,
      title: plan.title,
      destination: plan.destination,
      startDate: plan.startDate,
      endDate: plan.endDate,
      status: plan.status,
      intro: plan.intro,
      timezone: plan.timezone,
      themeJson: JSON.stringify(plan.theme),
      homeBaseJson: plan.homeBase ? JSON.stringify(plan.homeBase) : null,
      updatedAt: now,
    };
    db.insert(trips)
      .values({ id: plan.id, createdAt: now, ...row })
      .onConflictDoUpdate({ target: trips.id, set: row })
      .run();

    // Cascades remove stops and places. Checks, notes and revisions are not touched.
    db.delete(days).where(eq(days.tripId, plan.id)).run();
    db.delete(guideEntries).where(eq(guideEntries.tripId, plan.id)).run();
    db.delete(bookings).where(eq(bookings.tripId, plan.id)).run();

    plan.days.forEach((d, di) => {
      db.insert(days)
        .values({
          id: d.id, tripId: plan.id, position: di, date: d.date, title: d.title,
          kicker: d.kicker, intro: d.intro, gmapsUrl: d.gmapsUrl,
        })
        .run();
      d.stops.forEach((s, si) => {
        db.insert(stops)
          .values({
            id: s.id, dayId: d.id, position: si, startTime: s.startTime, endTime: s.endTime,
            timeLabel: s.timeLabel, title: s.title, summary: s.summary, lat: s.lat, lng: s.lng,
            wiki: s.wiki, commons: s.commons, badge: s.badge, badgeType: s.badgeType, bookingId: s.bookingId,
          })
          .run();
        s.places.forEach((p, pi) => {
          db.insert(places)
            .values({
              id: p.id, stopId: s.id, position: pi, name: p.name, wiki: p.wiki, commons: p.commons,
              history: p.history, observe: p.observe, curiosity: p.curiosity, tips: p.tips,
            })
            .run();
        });
      });
    });
    plan.guide.forEach((g, i) => {
      db.insert(guideEntries)
        .values({
          id: g.id, tripId: plan.id, position: i, kind: g.kind, title: g.title, category: g.category,
          body: g.body, wiki: g.wiki, commons: g.commons, extraJson: JSON.stringify(g.extra),
        })
        .run();
    });
    plan.bookings.forEach((b, i) => {
      db.insert(bookings)
        .values({
          id: b.id, tripId: plan.id, position: i, kind: b.kind, title: b.title, startsAt: b.startsAt,
          endsAt: b.endsAt, status: b.status, details: b.details, planB: b.planB,
        })
        .run();
    });
  });
}

export function loadPlan(db: Db, tripId: string): TripPlan | null {
  const t = db.select().from(trips).where(eq(trips.id, tripId)).get();
  if (!t) return null;

  const dayRows = db.select().from(days).where(eq(days.tripId, tripId)).orderBy(asc(days.position)).all();
  const dayIds = dayRows.map((d) => d.id);
  const stopRows = dayIds.length
    ? db.select().from(stops).where(inArray(stops.dayId, dayIds)).orderBy(asc(stops.position)).all()
    : [];
  const stopIds = stopRows.map((s) => s.id);
  const placeRows = stopIds.length
    ? db.select().from(places).where(inArray(places.stopId, stopIds)).orderBy(asc(places.position)).all()
    : [];

  const placesByStop = new Map<string, TripPlan["days"][number]["stops"][number]["places"]>();
  for (const p of placeRows) {
    const list = placesByStop.get(p.stopId) ?? [];
    list.push({
      id: p.id, name: p.name, wiki: p.wiki, commons: p.commons,
      history: p.history ?? "", observe: p.observe ?? "", curiosity: p.curiosity ?? "", tips: p.tips ?? "",
    });
    placesByStop.set(p.stopId, list);
  }
  const stopsByDay = new Map<string, TripPlan["days"][number]["stops"]>();
  for (const s of stopRows) {
    const list = stopsByDay.get(s.dayId) ?? [];
    list.push({
      id: s.id, startTime: s.startTime, endTime: s.endTime, timeLabel: s.timeLabel, title: s.title,
      summary: s.summary ?? "", lat: s.lat ?? 0, lng: s.lng ?? 0, wiki: s.wiki, commons: s.commons,
      badge: s.badge, badgeType: (s.badgeType ?? "tag") as "booked" | "walkin" | "tag",
      bookingId: s.bookingId, places: placesByStop.get(s.id) ?? [],
    });
    stopsByDay.set(s.dayId, list);
  }

  const guideRows = db.select().from(guideEntries).where(eq(guideEntries.tripId, tripId)).orderBy(asc(guideEntries.position)).all();
  const bookingRows = db.select().from(bookings).where(eq(bookings.tripId, tripId)).orderBy(asc(bookings.position)).all();

  return TripPlan.parse({
    id: t.id, slug: t.slug, title: t.title, destination: t.destination,
    startDate: t.startDate, endDate: t.endDate, status: t.status, intro: t.intro, timezone: t.timezone,
    theme: JSON.parse(t.themeJson),
    homeBase: t.homeBaseJson ? JSON.parse(t.homeBaseJson) : null,
    days: dayRows.map((d) => ({
      id: d.id, date: d.date, title: d.title, kicker: d.kicker ?? "", intro: d.intro ?? "",
      gmapsUrl: d.gmapsUrl, stops: stopsByDay.get(d.id) ?? [],
    })),
    guide: guideRows.map((g) => ({
      id: g.id, kind: g.kind, title: g.title, category: g.category, body: g.body ?? "",
      wiki: g.wiki, commons: g.commons, extra: g.extraJson ? JSON.parse(g.extraJson) : {},
    })),
    bookings: bookingRows.map((b) => ({
      id: b.id, kind: b.kind, title: b.title, startsAt: b.startsAt, endsAt: b.endsAt,
      status: b.status ?? "todo", details: b.details ?? "", planB: b.planB,
    })),
  });
}

export function listTrips(
  db: Db,
): Array<Pick<TripPlan, "id" | "slug" | "title" | "destination" | "startDate" | "endDate" | "status">> {
  return db
    .select({
      id: trips.id, slug: trips.slug, title: trips.title, destination: trips.destination,
      startDate: trips.startDate, endDate: trips.endDate, status: trips.status,
    })
    .from(trips)
    .orderBy(desc(trips.startDate))
    .all() as Array<Pick<TripPlan, "id" | "slug" | "title" | "destination" | "startDate" | "endDate" | "status">>;
}

/** Remove a trip and everything that cascades from it (including checks, notes, revisions). */
export function deletePlan(db: Db, tripId: string): void {
  db.delete(trips).where(eq(trips.id, tripId)).run();
}
