import type { Check, Note, TripDoc, TripPlan } from "../../shared/trip.js";

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type TripSummary = Pick<TripPlan, "id" | "slug" | "title" | "destination" | "startDate" | "endDate" | "status" | "theme">;
export type RevisionInfo = { id: number; createdAt: string; actor: string; summary: string };
export type StopPatch = {
  title?: string;
  startTime?: string | null;
  endTime?: string | null;
  timeLabel?: string | null;
};

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  // Writes always declare JSON (the server refuses other types) and stay same-origin.
  const write = method !== "GET" && method !== "HEAD";
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: write ? { "Content-Type": "application/json" } : undefined,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = "Errore di rete, riprova";
    try {
      const data = (await res.json()) as { error?: unknown };
      if (typeof data.error === "string") message = data.error;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const e = encodeURIComponent;
const trip = (id: string) => `/api/trips/${e(id)}`;

export const api = {
  me: () => request<{ id: string; name: string }>("GET", "/api/me"),
  users: () => request<{ id: string; name: string }[]>("GET", "/api/users"),
  trips: () => request<TripSummary[]>("GET", "/api/trips"),
  trip: (id: string) => request<TripDoc>("GET", trip(id)),
  revisions: (id: string) => request<RevisionInfo[]>("GET", `${trip(id)}/revisions`),
  setCheck: (tripId: string, stopId: string, done: boolean, doneAt?: string) =>
    request<void>("PUT", `${trip(tripId)}/checks/${e(stopId)}`, doneAt ? { done, doneAt } : { done }),
  addNote: (tripId: string, stopId: string | null, body: string) =>
    request<Note>("POST", `${trip(tripId)}/notes`, { stopId, body }),
  editStop: (tripId: string, stopId: string, patch: StopPatch) =>
    request<TripPlan>("PATCH", `${trip(tripId)}/stops/${e(stopId)}`, patch),
  deleteStop: (tripId: string, stopId: string) => request<TripPlan>("DELETE", `${trip(tripId)}/stops/${e(stopId)}`),
  setDayStops: (tripId: string, dayId: string, stopIds: string[]) =>
    request<TripPlan>("PUT", `${trip(tripId)}/days/${e(dayId)}/stops`, { stopIds }),
  restore: (tripId: string, revisionId: number) =>
    request<TripPlan>("POST", `${trip(tripId)}/revisions/${revisionId}/restore`),
};

export type { Check };
