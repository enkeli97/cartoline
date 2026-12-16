import type { Stop, TripPlan } from "../../shared/trip.js";
import { BadRequestError, NotFoundError } from "../errors.js";

export type StopPatch = {
  title?: string;
  startTime?: string | null;
  endTime?: string | null;
  timeLabel?: string | null;
};

const PATCH_KEYS = ["title", "startTime", "endTime", "timeLabel"] as const;

function hasStop(plan: TripPlan, stopId: string): boolean {
  return plan.days.some((d) => d.stops.some((s) => s.id === stopId));
}

/** Pure: returns a new plan. Times are re-validated by TripPlan in changePlan. */
export function editStop(plan: TripPlan, stopId: string, patch: StopPatch): TripPlan {
  const changes: Partial<Stop> = {};
  for (const k of PATCH_KEYS) {
    if (patch[k] !== undefined) (changes as Record<string, unknown>)[k] = patch[k];
  }
  if (Object.keys(changes).length === 0) throw new BadRequestError("Nessuna modifica indicata");
  if (!hasStop(plan, stopId)) throw new NotFoundError("Tappa non trovata");
  return {
    ...plan,
    days: plan.days.map((d) => ({ ...d, stops: d.stops.map((s) => (s.id === stopId ? { ...s, ...changes } : s)) })),
  };
}

export function deleteStop(plan: TripPlan, stopId: string): TripPlan {
  if (!hasStop(plan, stopId)) throw new NotFoundError("Tappa non trovata");
  return { ...plan, days: plan.days.map((d) => ({ ...d, stops: d.stops.filter((s) => s.id !== stopId) })) };
}

/** The day's stops become exactly `stopIds`, in order; stops of other days move. */
export function setDayStops(plan: TripPlan, dayId: string, stopIds: string[]): TripPlan {
  const day = plan.days.find((d) => d.id === dayId);
  if (!day) throw new NotFoundError("Giorno non trovato");
  if (new Set(stopIds).size !== stopIds.length) throw new BadRequestError("La lista contiene tappe duplicate");
  const all = new Map<string, Stop>();
  for (const d of plan.days) for (const s of d.stops) all.set(s.id, s);
  if (stopIds.some((id) => !all.has(id))) throw new BadRequestError("La lista contiene tappe sconosciute");
  const wanted = new Set(stopIds);
  if (day.stops.some((s) => !wanted.has(s.id))) {
    throw new BadRequestError("La lista deve contenere tutte le tappe del giorno");
  }
  return {
    ...plan,
    days: plan.days.map((d) =>
      d.id === dayId
        ? { ...d, stops: stopIds.map((id) => all.get(id)!) }
        : { ...d, stops: d.stops.filter((s) => !wanted.has(s.id)) },
    ),
  };
}
