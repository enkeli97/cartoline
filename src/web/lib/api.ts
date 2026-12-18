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

/**
 * How a failed load should be presented: a 404 means the thing does not exist
 * (no point retrying); anything else (timeout, server error, no network) may pass.
 */
export function loadErrorKind(e: unknown): "missing" | "network" {
  return e instanceof ApiError && e.status === 404 ? "missing" : "network";
}

/** Italian text for a failed write: the server's own message, never the browser's (fetch() fails in English). */
export function errorMessage(e: unknown): string {
  return e instanceof ApiError ? e.message : "Errore di rete, riprova";
}

export type TripSummary = Pick<TripPlan, "id" | "slug" | "title" | "destination" | "startDate" | "endDate" | "status" | "theme">;
export type RevisionInfo = { id: number; createdAt: string; actor: string; summary: string };
export type StopPatch = {
  title?: string;
  startTime?: string | null;
  endTime?: string | null;
  timeLabel?: string | null;
};

export const REQUEST_TIMEOUT_MS = 15_000;

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  // Writes always declare JSON (the server refuses other types) and stay same-origin.
  const write = method !== "GET" && method !== "HEAD";
  // A hung connection must end in the normal error path, not wait forever (the timer covers the body read too).
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: write ? { "Content-Type": "application/json" } : undefined,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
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
  } catch (err) {
    if (ctrl.signal.aborted) throw new ApiError(0, "Il server non risponde, riprova");
    throw err;
  } finally {
    clearTimeout(timer);
  }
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
