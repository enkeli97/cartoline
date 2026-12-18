import { serve } from "@hono/node-server";
import { Hono } from "hono";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import { sameOriginWrites } from "../../src/server/http/same-origin.js";

// The real Vite proxy in front of the real CSRF guard.
let api: ReturnType<typeof serve>;
let vite: ViteDevServer;
let web: string;

beforeAll(async () => {
  const app = new Hono();
  app.use("/api/*", sameOriginWrites());
  app.post("/api/x", (c) => c.json({ ok: true }));
  await new Promise<void>((ready) => (api = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 }, () => ready())));
  vi.stubEnv("API_PORT", String((api.address() as AddressInfo).port));
  const { default: config } = await import("../../vite.config.js");
  vite = await createServer({ ...config, configFile: false, logLevel: "silent", server: { ...config.server, host: "127.0.0.1", port: 0, ws: false } });
  await vite.listen();
  web = `http://127.0.0.1:${(vite.httpServer!.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await vite?.close();
  api?.close();
  vi.unstubAllEnvs();
});

const post = async (headers: Record<string, string>) => (await fetch(`${web}/api/x`, { method: "POST", headers })).status;

it("a write from the page that Vite serves reaches the API", async () => {
  expect(await post({ Origin: web, "Sec-Fetch-Site": "same-origin" })).toBe(200);
});

it("a write from another site is still refused", async () => {
  expect(await post({ Origin: "https://evil.example", "Sec-Fetch-Site": "cross-site" })).toBe(403);
  expect(await post({ Origin: "https://evil.example" })).toBe(403);
});
