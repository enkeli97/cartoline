import { Hono } from "hono";
import type { Config } from "../config.js";
import { ZodError } from "zod";
import type { Db } from "../db/index.js";
import { logError } from "../log.js";
import { BadRequestError, ConflictError, NotFoundError, UnsupportedMediaTypeError } from "../errors.js";
import { sameOriginWrites } from "./same-origin.js";
import { apiRoutes } from "./api.js";
import { mountStatic } from "./static.js";
import { tailscaleAuth, type AppEnv, type AuthEnv } from "./auth.js";

export type WebAppOptions = {
  staticDir?: string;
  /** Loaded configuration: the single source of truth in production. */
  config?: Pick<Config, "nodeEnv" | "devUser">;
  /** Test override; ignored when `config` is given. Without either, no dev user. */
  env?: AuthEnv;
};

export function createWebApp(db: Db, opts: WebAppOptions = {}): Hono<AppEnv> {
  const env = (): AuthEnv =>
    opts.config ? { NODE_ENV: opts.config.nodeEnv, CARTOLINE_DEV_USER: opts.config.devUser } : opts.env ?? {};
  const app = new Hono<AppEnv>();

  app.get("/health", (c) => c.json({ ok: true }));
  // CSRF guard first: a cross-site write is refused before identity is even looked at.
  app.use("/api/*", sameOriginWrites());
  app.use("/api/*", tailscaleAuth(db, env));
  app.route("/api", apiRoutes(db));

  if (opts.staticDir) mountStatic(app, opts.staticDir);

  app.notFound((c) => c.json({ error: "Risorsa non trovata" }, 404));

  app.onError((err, c) => {
    if (err instanceof NotFoundError) return c.json({ error: err.message }, 404);
    if (err instanceof BadRequestError) return c.json({ error: err.message }, 400);
    if (err instanceof UnsupportedMediaTypeError) return c.json({ error: err.message }, 415);
    if (err instanceof ZodError) return c.json({ error: "Richiesta non valida", issues: err.issues }, 400);
    if (err instanceof ConflictError) return c.json({ error: err.message, ids: err.ids }, 409);
    logError(err);
    return c.json({ error: "Errore interno" }, 500);
  });
  return app;
}
