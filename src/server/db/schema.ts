import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  tailscaleLogin: text("tailscale_login").notNull().unique(),
});

export const trips = sqliteTable("trips", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  destination: text("destination").notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date").notNull(),
  status: text("status").notNull(),
  intro: text("intro").notNull(),
  timezone: text("timezone").notNull(),
  themeJson: text("theme_json").notNull(),
  homeBaseJson: text("home_base_json"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const days = sqliteTable(
  "days",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    date: text("date").notNull(),
    title: text("title").notNull(),
    kicker: text("kicker"),
    intro: text("intro"),
    gmapsUrl: text("gmaps_url"),
  },
  (t) => [index("days_trip_id_idx").on(t.tripId)],
);

export const stops = sqliteTable(
  "stops",
  {
    id: text("id").primaryKey(),
    dayId: text("day_id").notNull().references(() => days.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    startTime: text("start_time"),
    endTime: text("end_time"),
    timeLabel: text("time_label"),
    title: text("title").notNull(),
    summary: text("summary"),
    lat: real("lat"),
    lng: real("lng"),
    wiki: text("wiki"),
    commons: text("commons"),
    badge: text("badge"),
    badgeType: text("badge_type"),
    bookingId: text("booking_id"), // plain text on purpose: no FK
  },
  (t) => [index("stops_day_id_idx").on(t.dayId)],
);

export const places = sqliteTable(
  "places",
  {
    id: text("id").primaryKey(),
    stopId: text("stop_id").notNull().references(() => stops.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    name: text("name").notNull(),
    wiki: text("wiki"),
    commons: text("commons"),
    history: text("history"),
    observe: text("observe"),
    curiosity: text("curiosity"),
    tips: text("tips"),
  },
  (t) => [index("places_stop_id_idx").on(t.stopId)],
);

export const guideEntries = sqliteTable(
  "guide_entries",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    category: text("category"),
    body: text("body"),
    wiki: text("wiki"),
    commons: text("commons"),
    extraJson: text("extra_json"),
  },
  (t) => [index("guide_entries_trip_id_idx").on(t.tripId)],
);

export const bookings = sqliteTable(
  "bookings",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    startsAt: text("starts_at"),
    endsAt: text("ends_at"),
    status: text("status"),
    details: text("details"),
    planB: text("plan_b"),
  },
  (t) => [index("bookings_trip_id_idx").on(t.tripId)],
);

// stop_id has no FK on purpose: checks and notes survive a revert that removes the stop.
export const checks = sqliteTable(
  "checks",
  {
      tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
      stopId: text("stop_id").notNull(),
      doneAt: text("done_at").notNull(),
      doneBy: text("done_by").notNull(),
    },
    (t) => [primaryKey({ columns: [t.tripId, t.stopId] })],
  );

  export const notes = sqliteTable(
    "notes",
  {
    id: text("id").primaryKey(),
    tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    stopId: text("stop_id"),
    author: text("author").notNull(),
    body: text("body").notNull(),
    createdAt: text("created_at").notNull(),
  },
  (t) => [index("notes_trip_id_idx").on(t.tripId)],
);

export const revisions = sqliteTable(
  "revisions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    tripId: text("trip_id").notNull().references(() => trips.id, { onDelete: "cascade" }),
    createdAt: text("created_at").notNull(),
    actor: text("actor").notNull(),
    summary: text("summary").notNull(),
    snapshotJson: text("snapshot_json").notNull(),
  },
  (t) => [index("revisions_trip_id_id_idx").on(t.tripId, t.id)],
);
