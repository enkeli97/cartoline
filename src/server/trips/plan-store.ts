import { and, asc, desc, eq, inArray, ne } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { logError } from "../log.js";
import { bookings, days, guideEntries, places, stops, trips } from "../db/schema.js";
import { Theme, TripPlan } from "../../shared/trip.js";
import { ConflictError } from "../errors.js";
import { upgradeSnapshot, upgradeTheme } from "./snapshot.js";

/** Run fn inside the current transaction if one is open, else in a new one. Synchronous. */
export function inTx<T>(db: Db, fn: () => T): T {
  if (db.$client.inTransaction) return fn();
  return db.transaction(() => fn(), { behavior: "immediate" });
}

/** Ids of the plan's children that already belong to a different trip (ids are global PKs). */
function foreignIds(db: Db, plan: TripPlan): string[] {
  const found: string[] = [];
  const check = (ids: string[], q: (chunk: string[]) => Array<{ id: string }>) => {
    for (let i = 0; i < ids.length; i += 500) for (const r of q(ids.slice(i, i + 500))) found.push(r.id);
  };
  const dayIds = plan.days.map((d) => d.id);
  const stopIds = plan.days.flatMap((d) => d.stops.map((s) => s.id));
  const placeIds = plan.days.flatMap((d) => d.stops.flatMap((s) => s.places.map((p) => p.id)));
  check(dayIds, (c) =>
    db.select({ id: days.id }).from(days).where(and(inArray(days.id, c), ne(days.tripId, plan.id))).all());
  check(stopIds, (c) =>
    db.select({ id: stops.id }).from(stops).innerJoin(days, eq(stops.dayId, days.id))
      .where(and(inArray(stops.id, c), ne(days.tripId, plan.id))).all());
  check(placeIds, (c) =>
    db.select({ id: places.id }).from(places).innerJoin(stops, eq(places.stopId, stops.id))
      .innerJoin(days, eq(stops.dayId, days.id)).where(and(inArray(places.id, c), ne(days.tripId, plan.id))).all());
  check(plan.guide.map((g) => g.id), (c) =>
    db.select({ id: guideEntries.id }).from(guideEntries)
      .where(and(inArray(guideEntries.id, c), ne(guideEntries.tripId, plan.id))).all());
  check(plan.bookings.map((b) => b.id), (c) =>
    db.select({ id: bookings.id }).from(bookings)
      .where(and(inArray(bookings.id, c), ne(bookings.tripId, plan.id))).all());
  return [...new Set(found)];
}

export function savePlan(db: Db, input: TripPlan): void {
  const plan = TripPlan.parse(input);
  inTx(db, () => {
    const clash = foreignIds(db, plan);
    if (clash.length > 0)
      throw new ConflictError(`Identificativi già usati da un altro viaggio: ${clash.join(", ")}`, clash);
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

  return TripPlan.parse(upgradeSnapshot({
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
  }));
}

export type TripSummary = Pick<TripPlan, "id" | "slug" | "title" | "destination" | "startDate" | "endDate" | "status" | "theme">;

export function listTrips(db: Db): TripSummary[] {
  return db
    .select({
      id: trips.id, slug: trips.slug, title: trips.title, destination: trips.destination,
      startDate: trips.startDate, endDate: trips.endDate, status: trips.status, themeJson: trips.themeJson,
    })
    .from(trips)
    .orderBy(desc(trips.startDate))
    .all()
    .map(({ themeJson, ...t }) => ({ ...t, theme: storedTheme(t.id, themeJson) }) as TripSummary);
}

const NEUTRAL_THEME: Theme = { primary: "#2f4f5f", accent: "#a8741a", eyebrow: "" };

/**
 * One unreadable theme must not break the whole trip list: keep the valid core
 * colours if possible, else fall back to the neutral look, and log it.
 */
function storedTheme(tripId: string, json: string): Theme {
  let raw: unknown;
  try {
    raw = upgradeTheme(JSON.parse(json));
  } catch {
    raw = null;
  }
  const full = Theme.safeParse(raw);
  if (full.success) return full.data;
  const paths = full.error.issues.map((i) => i.path.join(".") || "(root)").join(", ");
  logError(new Error(`listTrips: invalid theme for trip ${tripId} (${paths})`));
  const core = Theme.pick({ primary: true, accent: true, eyebrow: true }).safeParse(raw);
  return core.success ? core.data : NEUTRAL_THEME;
}

/** Remove a trip and everything that cascades from it (including checks, notes, revisions). */
export function deletePlan(db: Db, tripId: string): void {
  db.delete(trips).where(eq(trips.id, tripId)).run();
}
