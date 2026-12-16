import { Hono } from "hono";
import type { Db } from "../db/index.js";
import { NotFoundError } from "../errors.js";
import { loadTripDoc } from "../trips/diary.js";
import { listTrips, loadPlan } from "../trips/plan-store.js";
import { listRevisions } from "../trips/revisions.js";
import type { AppEnv } from "./auth.js";

/** One concrete example per route; the auth test iterates over it. */
export const API_ROUTES: Array<{ method: string; path: string }> = [
  { method: "GET", path: "/api/me" },
  { method: "GET", path: "/api/trips" },
  { method: "GET", path: "/api/trips/dublino-2026" },
  { method: "GET", path: "/api/trips/dublino-2026/revisions" },
];

export function apiRoutes(db: Db): Hono<AppEnv> {
  const api = new Hono<AppEnv>();
  api.get("/me", (c) => {
    const { id, name } = c.get("user");
    return c.json({ id, name });
  });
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
  return api;
}
