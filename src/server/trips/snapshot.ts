import { EYEBROW_MAX, HttpUrl, type TripPlan } from "../../shared/trip.js";

/**
 * Version of the plan shape written in revision snapshots; snapshots older than #22 have none.
 * Raise it when a change to TripPlan needs an upgrade that depends on the stored shape.
 */
export const SNAPSHOT_VERSION = 1;

export function snapshotJson(plan: TripPlan): string {
  return JSON.stringify({ schemaVersion: SNAPSHOT_VERSION, ...plan });
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** An eyebrow stored before it had a limit is cut to fit, never in the middle of an emoji. */
export function upgradeTheme(theme: unknown): unknown {
  if (!isObject(theme) || typeof theme.eyebrow !== "string" || theme.eyebrow.length <= EYEBROW_MAX) return theme;
  return { ...theme, eyebrow: theme.eyebrow.slice(0, EYEBROW_MAX).replace(/[\uD800-\uDBFF]$/, "") };
}

function upgradeDay(day: unknown): unknown {
  if (!isObject(day) || typeof day.gmapsUrl !== "string" || HttpUrl.safeParse(day.gmapsUrl).success) return day;
  return { ...day, gmapsUrl: null };
}

/**
 * Makes a stored plan (revision snapshot or database rows) fit the current TripPlan: run it before
 * every TripPlan.parse of stored data. The cleaning never trusts `schemaVersion`, so a snapshot
 * cannot skip it. Anything else that is wrong is left for TripPlan to refuse.
 */
export function upgradeSnapshot(raw: unknown): unknown {
  if (!isObject(raw)) return raw;
  return {
    ...raw,
    theme: upgradeTheme(raw.theme),
    days: Array.isArray(raw.days) ? raw.days.map(upgradeDay) : raw.days,
  };
}
