import { Hono } from "hono";
import { z } from "zod";
import { HHMM } from "../../shared/trip.js";
import type { Db } from "../db/index.js";
import { BadRequestError, NotFoundError, UnsupportedMediaTypeError } from "../errors.js";
import { addNote, findRepeatedNote, loadTripDoc, setCheck } from "../trips/diary.js";
import { listUsers } from "../users.js";
import { listTrips, loadPlan } from "../trips/plan-store.js";
import { deleteStop, editStop, setDayStops } from "../trips/edits.js";
import { changePlan, listRevisions, revertToRevision } from "../trips/revisions.js";
import type { AppEnv } from "./auth.js";

/** One concrete example per route; the auth test iterates over it. */
export const API_ROUTES: Array<{ method: string; path: string }> = [
  { method: "GET", path: "/api/me" },
  { method: "GET", path: "/api/users" },
  { method: "GET", path: "/api/trips" },
  { method: "GET", path: "/api/trips/dublino-2026" },
  { method: "GET", path: "/api/trips/dublino-2026/revisions" },
  { method: "PUT", path: "/api/trips/dublino-2026/checks/some-stop" },
  { method: "POST", path: "/api/trips/dublino-2026/notes" },
  { method: "PATCH", path: "/api/trips/dublino-2026/stops/some-stop" },
  { method: "DELETE", path: "/api/trips/dublino-2026/stops/some-stop" },
  { method: "PUT", path: "/api/trips/dublino-2026/days/some-day/stops" },
  { method: "POST", path: "/api/trips/dublino-2026/revisions/1/restore" },
];

const CheckBody = z.object({ done: z.boolean(), doneAt: z.iso.datetime().optional() });
const NoteBody = z.object({
  stopId: z.string().min(1).nullable(),
  body: z.string().min(1).max(2000),
  /** Set by the web app so that sending the same note twice stores it once. */
  id: z.uuid().optional(),
  createdAt: z.iso.datetime().optional(),
});
const PatchBody = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  startTime: HHMM.nullable().optional(),
  endTime: HHMM.nullable().optional(),
  timeLabel: z.string().max(100).nullable().optional(),
});
const StopIdsBody = z.object({ stopIds: z.array(z.string().min(1)) });

/** Keeps revision summaries under the 200-char limit. */
const short = (t: string): string => (t.length > 150 ? `${t.slice(0, 149)}…` : t);

/**
 * Parses a JSON body. Content-Type must be application/json: Hono would parse
 * JSON whatever the type, and text/plain is what a cross-site no-cors form or
 * fetch can send without a preflight.
 */
async function readJson(c: { req: { json: () => Promise<unknown>; header: (name: string) => string | undefined } }): Promise<unknown> {
  const type = (c.req.header("content-type") ?? "").split(";")[0]!.trim().toLowerCase();
  if (type !== "application/json") throw new UnsupportedMediaTypeError("Il corpo della richiesta deve essere JSON");
  try {
    return await c.req.json();
  } catch {
    throw new BadRequestError("Corpo della richiesta non valido");
  }
}

export function apiRoutes(db: Db): Hono<AppEnv> {
  const api = new Hono<AppEnv>();
  api.get("/me", (c) => {
    const { id, name } = c.get("user");
    return c.json({ id, name });
  });
  api.get("/users", (c) => c.json(listUsers(db).map(({ id, name }) => ({ id, name }))));
  api.get("/trips", (c) => c.json(listTrips(db)));
  api.get("/trips/:tripId", (c) => {
    const doc = loadTripDoc(db, c.req.param("tripId"));
    if (!doc) throw new NotFoundError("Viaggio non trovato");
    return c.json(doc);
  });
  api.get("/trips/:tripId/revisions", (c) => {
    const tripId = c.req.param("tripId");
    if (!loadPlan(db, tripId)) throw new NotFoundError("Viaggio non trovato");
    return c.json(listRevisions(db, tripId));
  });

  const requirePlan = (tripId: string) => {
    const plan = loadPlan(db, tripId);
    if (!plan) throw new NotFoundError("Viaggio non trovato");
    return plan;
  };
  const findStop = (plan: NonNullable<ReturnType<typeof loadPlan>>, stopId: string) =>
    plan.days.flatMap((d) => d.stops).find((s) => s.id === stopId);

  api.put("/trips/:tripId/checks/:stopId", async (c) => {
    const tripId = c.req.param("tripId");
    const stopId = c.req.param("stopId");
    const body = CheckBody.parse(await readJson(c));
    const known = findStop(requirePlan(tripId), stopId);
    if (body.done && !known) throw new NotFoundError("Tappa non trovata");
    const applied = setCheck(db, tripId, stopId, body.done, c.get("user").id, body.doneAt);
    return applied ? c.body(null, 204) : c.json({ applied }, 200);
  });

  api.post("/trips/:tripId/notes", async (c) => {
    const tripId = c.req.param("tripId");
    const body = NoteBody.parse(await readJson(c));
    const plan = requirePlan(tripId);
    const author = c.get("user").id;
    // Before the stop check: the stop may have been deleted after the first, successful, attempt.
    const repeated = body.id ? findRepeatedNote(db, tripId, author, body.id) : null;
    if (repeated) return c.json(repeated, 200);
    // A note on an unknown stop would be stored but never shown anywhere.
    if (body.stopId !== null && !findStop(plan, body.stopId)) throw new BadRequestError("Tappa non trovata");
    return c.json(addNote(db, tripId, { ...body, author }), 201);
  });

  api.patch("/trips/:tripId/stops/:stopId", async (c) => {
    const tripId = c.req.param("tripId");
    const stopId = c.req.param("stopId");
    const patch = PatchBody.parse(await readJson(c));
    const current = requirePlan(tripId);
    const title = findStop(editStop(current, stopId, patch), stopId)!.title;
    const plan = changePlan(db, tripId, c.get("user").id, `Modificata tappa «${short(title)}»`, (p) => editStop(p, stopId, patch));
    return c.json(plan);
  });

  api.delete("/trips/:tripId/stops/:stopId", (c) => {
    const tripId = c.req.param("tripId");
    const stopId = c.req.param("stopId");
    const stop = findStop(requirePlan(tripId), stopId);
    if (!stop) throw new NotFoundError("Tappa non trovata");
    return c.json(
      changePlan(db, tripId, c.get("user").id, `Eliminata tappa «${short(stop.title)}»`, (p) => deleteStop(p, stopId)),
    );
  });

  api.put("/trips/:tripId/days/:dayId/stops", async (c) => {
    const tripId = c.req.param("tripId");
    const dayId = c.req.param("dayId");
    const { stopIds } = StopIdsBody.parse(await readJson(c));
    const day = requirePlan(tripId).days.find((d) => d.id === dayId);
    if (!day) throw new NotFoundError("Giorno non trovato");
    return c.json(
      changePlan(db, tripId, c.get("user").id, `Riordinate le tappe di ${short(day.title)}`, (p) => setDayStops(p, dayId, stopIds)),
    );
  });

  api.post("/trips/:tripId/revisions/:revisionId/restore", (c) => {
    const tripId = c.req.param("tripId");
    const raw = c.req.param("revisionId");
    if (!/^[1-9]\d*$/.test(raw)) throw new BadRequestError("Identificativo revisione non valido");
    requirePlan(tripId);
    return c.json(revertToRevision(db, tripId, Number(raw), c.get("user").id));
  });

  return api;
}
