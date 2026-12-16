import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize, sep } from "node:path";
import type { Hono } from "hono";
import type { AppEnv } from "./auth.js";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

async function readFileIn(root: string, urlPath: string): Promise<Buffer | null> {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (rel.includes("\0")) return null;
  const full = normalize(join(root, rel));
  if (full !== root && !full.startsWith(root + sep)) return null;
  try {
    if (!(await stat(full)).isFile()) return null;
    return await readFile(full);
  } catch {
    return null;
  }
}

const RESERVED = ["/health", "/api", "/mcp", "/oauth", "/.well-known"];

/** Serves the built SPA; GETs outside /api and /health that are not files get index.html. */
export function mountStatic(app: Hono<AppEnv>, staticDir: string): void {
  const root = normalize(staticDir).replace(/[\\/]+$/, "");
  app.get("*", async (c) => {
    const path = c.req.path;
    // Never mask API, health or public-surface paths (they live only on the MCP listener) with index.html.
    if (RESERVED.some((p) => path === p || path.startsWith(`${p}/`))) return c.notFound();
    const file = path === "/" ? null : await readFileIn(root, path);
    if (file) {
      const type = TYPES[extname(path).toLowerCase()] ?? "application/octet-stream";
      const headers: Record<string, string> = { "Content-Type": type };
      if (path.startsWith("/assets/")) headers["Cache-Control"] = "public, max-age=31536000, immutable";
      return c.body(new Uint8Array(file), 200, headers);
    }
    if (extname(path)) return c.notFound(); // missing asset: do not mask with index.html
    const index = await readFileIn(root, "index.html");
    if (!index) return c.notFound();
    return c.body(new Uint8Array(index), 200, { "Content-Type": TYPES[".html"]!, "Cache-Control": "no-cache" });
  });
}
