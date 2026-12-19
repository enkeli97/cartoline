import { z } from "zod";

export const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "expected HH:MM (24h, zero-padded)");
export const ISODate = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/, "expected YYYY-MM-DD");
/** A day, with a time only when one is known. As text, a bare day sorts before every time of that day. */
export const LocalDateOrDateTime = z
  .string()
  .regex(
    /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d)?$/,
    "expected YYYY-MM-DD or YYYY-MM-DDTHH:MM",
  );
export const HexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "expected #rrggbb");
/** Stored values are rendered as links. */
export const HttpUrl = z
  .string()
  .max(2000)
  .regex(/^https?:\/\/\S+$/i, "Sono ammessi solo indirizzi http(s)://");

export const Place = z.object({
  id: z.string().min(1),
  name: z.string(),
  wiki: z.string().nullable(),
  commons: z.string().nullable(),
  history: z.string(),
  observe: z.string(),
  curiosity: z.string(),
  tips: z.string(),
});
export type Place = z.infer<typeof Place>;

export const Stop = z.object({
  id: z.string().min(1),
  startTime: HHMM.nullable(),
  endTime: HHMM.nullable(),
  timeLabel: z.string().nullable(),
  title: z.string(),
  summary: z.string(),
  lat: z.number(),
  lng: z.number(),
  wiki: z.string().nullable(),
  commons: z.string().nullable(),
  badge: z.string().nullable(),
  badgeType: z.enum(["booked", "walkin", "tag"]),
  bookingId: z.string().nullable(),
  places: z.array(Place),
});
export type Stop = z.infer<typeof Stop>;

export const Day = z.object({
  id: z.string().min(1),
  date: ISODate,
  title: z.string(),
  kicker: z.string(),
  intro: z.string(),
  gmapsUrl: HttpUrl.nullable(),
  stops: z.array(Stop),
});
export type Day = z.infer<typeof Day>;

export const GuideEntry = z.object({
  id: z.string().min(1),
  kind: z.enum(["food", "art", "history", "glossary", "tip"]),
  title: z.string(),
  category: z.string().nullable(),
  body: z.string(),
  wiki: z.string().nullable(),
  commons: z.string().nullable(),
  extra: z.record(z.string(), z.unknown()),
});
export type GuideEntry = z.infer<typeof GuideEntry>;

export const Booking = z.object({
  id: z.string().min(1),
  kind: z.enum(["flight", "lodging", "transport", "ticket", "restaurant", "other"]),
  title: z.string(),
  startsAt: LocalDateOrDateTime.nullable(),
  endsAt: LocalDateOrDateTime.nullable(),
  status: z.enum(["booked", "walkin", "todo"]),
  details: z.string(),
  planB: z.string().nullable(),
});
export type Booking = z.infer<typeof Booking>;

export const Check = z.object({
  stopId: z.string(),
  doneAt: z.string(),
  doneBy: z.string(),
});
export type Check = z.infer<typeof Check>;

export const Note = z.object({
  id: z.string(),
  stopId: z.string().nullable(),
  author: z.string(),
  body: z.string(),
  createdAt: z.string(),
});
export type Note = z.infer<typeof Note>;

/**
 * Curated motifs drawn by the web app (src/web/lib/motifs.ts); "compass" is the default.
 * APPEND-ONLY: stored trips and revision snapshots are parsed with this enum, so
 * removing or renaming a name makes them unloadable. Add names, never remove them.
 */
export const MOTIF_NAMES = [
  "compass", "shamrock", "tower", "bridge", "wave", "mountain", "sun", "castle", "tram", "leaf", "star",
] as const;
export const MotifName = z.enum(MOTIF_NAMES);
export type MotifName = z.infer<typeof MotifName>;

/**
 * Heading fonts; body text always stays DM Sans. "fraunces" is the default.
 * APPEND-ONLY, for the same reason as MOTIF_NAMES.
 */
export const DISPLAY_FONTS = ["fraunces", "playfair", "cormorant", "dm-serif", "space-grotesk", "archivo"] as const;
export const DisplayFont = z.enum(DISPLAY_FONTS);
export type DisplayFont = z.infer<typeof DisplayFont>;

export const EYEBROW_MAX = 200;

/**
 * Per-trip look. Only primary/accent/eyebrow are required: the place-specific
 * fields are optional so revision snapshots written before they existed still parse.
 */
export const Theme = z.object({
  primary: HexColor,
  accent: HexColor,
  eyebrow: z.string().max(EYEBROW_MAX),
  /** 2–5 colours (a flag or local palette) for the thin bar under the navbar and on the trip card. */
  stripe: z.array(HexColor).min(2).max(5).optional(),
  motif: MotifName.optional(),
  displayFont: DisplayFont.optional(),
  /** Page background tint. */
  paper: HexColor.optional(),
});
export type Theme = z.infer<typeof Theme>;

export const TripPlanBase = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  title: z.string(),
  destination: z.string(),
  startDate: ISODate,
  endDate: ISODate,
  status: z.enum(["idea", "planned", "ongoing", "done"]),
  intro: z.string(),
  timezone: z.string(),
  theme: Theme,
  homeBase: z.object({ name: z.string(), lat: z.number(), lng: z.number() }).nullable(),
  days: z.array(Day),
  guide: z.array(GuideEntry),
  bookings: z.array(Booking),
});

type PlanShape = z.infer<typeof TripPlanBase>;

function checkPlan(plan: PlanShape, ctx: z.RefinementCtx): void {
  const issue = (message: string, path: (string | number)[]) =>
    ctx.addIssue({ code: "custom", message, path });

  if (plan.endDate < plan.startDate) {
    issue("endDate must not be before startDate", ["endDate"]);
  }

  const dup = (kind: string, seen: Set<string>, id: string, path: (string | number)[]) => {
    if (seen.has(id)) issue(`duplicate ${kind} id "${id}"`, path);
    seen.add(id);
  };
  const dayIds = new Set<string>();
  const stopIds = new Set<string>();
  const placeIds = new Set<string>();
  const guideIds = new Set<string>();
  const bookingIds = new Set<string>();

  plan.bookings.forEach((b, i) => dup("booking", bookingIds, b.id, ["bookings", i, "id"]));
  plan.guide.forEach((g, i) => dup("guide", guideIds, g.id, ["guide", i, "id"]));

  plan.days.forEach((day, di) => {
    dup("day", dayIds, day.id, ["days", di, "id"]);
    day.stops.forEach((stop, si) => {
      const sp = ["days", di, "stops", si];
      dup("stop", stopIds, stop.id, [...sp, "id"]);
      if (stop.startTime && stop.endTime && stop.endTime < stop.startTime) {
        issue("endTime must not be before startTime", [...sp, "endTime"]);
      }
      if (stop.bookingId !== null && !bookingIds.has(stop.bookingId)) {
        issue(`bookingId "${stop.bookingId}" matches no booking`, [...sp, "bookingId"]);
      }
      stop.places.forEach((place, pi) => dup("place", placeIds, place.id, [...sp, "places", pi, "id"]));
    });
  });
}

export const TripPlan = TripPlanBase.superRefine(checkPlan);
export type TripPlan = z.infer<typeof TripPlan>;

export const TripDoc = TripPlanBase.extend({
  checks: z.array(Check),
  notes: z.array(Note),
}).superRefine(checkPlan);
export type TripDoc = z.infer<typeof TripDoc>;
