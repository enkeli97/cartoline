import { Hono } from "hono";
import { ZodError } from "zod";
import type { Db } from "../db/index.js";
import { BadRequestError, ConflictError, NotFoundError, UnsupportedMediaTypeError } from "../errors.js";
import { sameOriginWrites } from "./same-origin.js";
import { apiRoutes } from "./api.js";
import { mountStatic } from "./static.js";
import { tailscaleAuth, type AppEnv, type AuthEnv } from "./auth.js";

export type WebAppOptions = { staticDir?: string; env?: AuthEnv };

export function createWebApp(db: Db, opts: WebAppOptions = {}): Hono<AppEnv> {
  const env = () => opts.env ?? { NODE_ENV: process.env.NODE_ENV, VIAGGI_DEV_USER: process.env.VIAGGI_DEV_USER };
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
    console.error(err);
    return c.json({ error: "Errore interno" }, 500);
  });
  return app;
}
