import { createMiddleware } from "hono/factory";
import type { Db } from "../db/index.js";
import { listUsers, type User } from "../users.js";

export type AuthEnv = { NODE_ENV?: string; CARTOLINE_DEV_USER?: string };
export type AppEnv = { Variables: { user: User } };

/** Identity comes only from the Tailscale-User-Login header (exact match). */
export function tailscaleAuth(db: Db, env: () => AuthEnv) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const users = listUsers(db);
    const login = c.req.header("Tailscale-User-Login");
    let user = login ? users.find((u) => u.tailscaleLogin === login) : undefined;
    // Anything through tailscaled carries x-forwarded-for: never a dev user (same rule as MCP).
    if (!user && !login && !c.req.header("x-forwarded-for")) {
      const e = env();
      if (e.NODE_ENV !== "production" && e.CARTOLINE_DEV_USER) user = users.find((u) => u.id === e.CARTOLINE_DEV_USER);
    }
    if (!user) return c.json({ error: "Accesso non autorizzato" }, 401);
    c.set("user", user);
    await next();
  });
}
