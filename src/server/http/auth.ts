import { createMiddleware } from "hono/factory";
import type { Db } from "../db/index.js";
import { listUsers, type User } from "../users.js";

export type AuthEnv = { NODE_ENV?: string; VIAGGI_DEV_USER?: string };
export type AppEnv = { Variables: { user: User } };

/** Identity comes only from the Tailscale-User-Login header (exact match). */
export function tailscaleAuth(db: Db, env: () => AuthEnv) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const users = listUsers(db);
    const login = c.req.header("Tailscale-User-Login");
    let user = login ? users.find((u) => u.tailscaleLogin === login) : undefined;
    if (!user && !login) {
      const e = env();
      if (e.NODE_ENV !== "production" && e.VIAGGI_DEV_USER) user = users.find((u) => u.id === e.VIAGGI_DEV_USER);
    }
    if (!user) return c.json({ error: "Accesso non autorizzato" }, 401);
    c.set("user", user);
    await next();
  });
}
