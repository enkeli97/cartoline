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

/** The server did not answer: no network, timeout, or the proxy in front of it has no app to talk to. */
const GATEWAY_ERRORS = [502, 503, 504];
export function isUnreachable(e: unknown): boolean {
  return e instanceof ApiError && (e.status === 0 || GATEWAY_ERRORS.includes(e.status));
}

let onReachability: (reachable: boolean) => void = () => {};
/** Told after every request whether the server answered. One listener: the offline layer. */
export function watchReachability(fn: (reachable: boolean) => void): void {
  onReachability = fn;
}

const NETWORK_ERROR = "Errore di rete, riprova";

/** Italian text for a failure: an ApiError's own message, never the browser's (fetch and storage fail in English). */
export function errorMessage(e: unknown, fallback = NETWORK_ERROR): string {
  return e instanceof ApiError ? e.message : fallback;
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

let started = 0;
/** The latest started request that got an answer. */
let lastAnswered = 0;

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const turn = ++started;
  const answered = () => {
    lastAnswered = Math.max(lastAnswered, turn);
    onReachability(true);
  };
  try {
    const value = await send<T>(method, path, body);
    answered();
    return value;
  } catch (err) {
    if (!isUnreachable(err)) answered();
    // A request stuck on a dead connection fails late: one started after it already got through.
    else if (turn > lastAnswered) onReachability(false);
    throw err;
  }
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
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
      let message = NETWORK_ERROR;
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
    // fetch() reports a missing network as a TypeError with an English message.
    if (err instanceof TypeError) throw new ApiError(0, NETWORK_ERROR);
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
  /** `applied: false` when the server has a newer check for the stop and kept it. */
  setCheck: (tripId: string, stopId: string, done: boolean, doneAt: string) =>
    request<{ applied: false } | undefined>("PUT", `${trip(tripId)}/checks/${e(stopId)}`, { done, doneAt }),
  addNote: (tripId: string, note: { id: string; stopId: string | null; body: string; createdAt: string }) =>
    request<Note>("POST", `${trip(tripId)}/notes`, note),
  editStop: (tripId: string, stopId: string, patch: StopPatch) =>
    request<TripPlan>("PATCH", `${trip(tripId)}/stops/${e(stopId)}`, patch),
  deleteStop: (tripId: string, stopId: string) => request<TripPlan>("DELETE", `${trip(tripId)}/stops/${e(stopId)}`),
  setDayStops: (tripId: string, dayId: string, stopIds: string[]) =>
    request<TripPlan>("PUT", `${trip(tripId)}/days/${e(dayId)}/stops`, { stopIds }),
  restore: (tripId: string, revisionId: number) =>
    request<TripPlan>("POST", `${trip(tripId)}/revisions/${revisionId}/restore`),
};

export type { Check };
