import { Hono } from "hono";
import type { Db } from "../db/index.js";
import type { AppEnv } from "./auth.js";

/** One concrete example per route; the auth test iterates over it. */
export const API_ROUTES: Array<{ method: string; path: string }> = [{ method: "GET", path: "/api/me" }];

export function apiRoutes(_db: Db): Hono<AppEnv> {
  const api = new Hono<AppEnv>();
  api.get("/me", (c) => {
    const { id, name } = c.get("user");
    return c.json({ id, name });
  });
  return api;
}
