import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { createMcpApp } from "../../../src/server/mcp/http.js";
import { loadPlan } from "../../../src/server/trips/plan-store.js";
import { runImport } from "../../../scripts/import-dublino/main.js";
import { revisionCount } from "./helpers.js";

let dir: string;
let db: Db;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-mcp-http-"));
  const dbPath = join(dir, "t.db");
  runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
  db = openDb(dbPath);
});
afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

const DEV = { NODE_ENV: "development", CARTOLINE_MCP_DEV_USER: "antonio" };
const HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };

let nextId = 1;
function rpc(app: ReturnType<typeof createMcpApp>, method: string, params: unknown = {}) {
  return app.request("/mcp", {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
  });
}

const INIT = { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } };

const ALL_TOOLS = [
  "list_trips", "get_trip_overview", "get_trip_settings", "get_day", "get_stop", "get_guide",
  "create_trip", "update_trip", "upsert_day", "delete_day",
  "upsert_stop", "delete_stop", "move_stop", "set_places", "upsert_guide_entry", "delete_guide_entry",
  "upsert_booking", "delete_booking", "add_note", "list_revisions", "revert_to_revision",
];
const DESTRUCTIVE = ["delete_day", "delete_stop", "delete_guide_entry", "delete_booking", "revert_to_revision"];
const READ_ONLY = ["list_trips", "get_trip_overview", "get_trip_settings", "get_day", "get_stop", "get_guide", "list_revisions"];

describe("mcp http", () => {
  it("initialize then tools/list returns all 21 tools with the right annotations", async () => {
    const app = createMcpApp(db, { env: DEV });
    const init = await rpc(app, "initialize", INIT);
    expect(init.status).toBe(200);
    expect(init.headers.get("mcp-session-id")).toBeNull();
    const initBody = await init.json();
    expect(initBody.result.serverInfo.name).toBe("cartoline");
    expect(initBody.result.instructions).toContain("summary");

    const list = await rpc(app, "tools/list");
    expect(list.status).toBe(200);
    const tools: Array<{ name: string; annotations?: Record<string, boolean> }> = (await list.json()).result.tools;
    expect(tools.map((t) => t.name).sort()).toEqual([...ALL_TOOLS].sort());
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint === true, t.name).toBe(READ_ONLY.includes(t.name));
      expect(t.annotations?.destructiveHint === true, t.name).toBe(DESTRUCTIVE.includes(t.name));
    }
  });

  it("tools/call list_trips works with the dev actor", async () => {
    const app = createMcpApp(db, { env: DEV });
    const res = await rpc(app, "tools/call", { name: "list_trips", arguments: {} });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.result.isError).toBeFalsy();
    expect(JSON.parse(body.result.content[0].text)[0].id).toBe("dublino-2026");
  });

  it("writes are attributed to llm:<dev user>", async () => {
    const app = createMcpApp(db, { env: DEV });
    const res = await rpc(app, "tools/call", {
      name: "update_trip", arguments: { summary: "Titolo via HTTP", tripId: "dublino-2026", title: "Dublino HTTP" },
    });
    expect((await res.json()).result.isError).toBeFalsy();
    expect(loadPlan(db, "dublino-2026")!.title).toBe("Dublino HTTP");
  });

  it("production without auth is rejected", async () => {
    const n = revisionCount(db);
    const app = createMcpApp(db, { env: { NODE_ENV: "production", CARTOLINE_MCP_DEV_USER: "antonio" } });
    const res = await rpc(app, "tools/call", {
      name: "update_trip", arguments: { summary: "Non deve passare", tripId: "dublino-2026", title: "Hack" },
    });
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("Accesso non autorizzato");
    expect(revisionCount(db)).toBe(n);
    expect(loadPlan(db, "dublino-2026")!.title).not.toBe("Hack");
  });

  it("no dev user, or an unknown one, is rejected", async () => {
    for (const env of [{ NODE_ENV: "development" }, { NODE_ENV: "development", CARTOLINE_MCP_DEV_USER: "mallory" }]) {
      const res = await rpc(createMcpApp(db, { env }), "tools/list");
      expect(res.status).toBe(401);
    }
  });

  it("GET and DELETE /mcp answer 405; other paths 404 JSON", async () => {
    const app = createMcpApp(db, { env: DEV });
    for (const method of ["GET", "DELETE"]) {
      const res = await app.request("/mcp", { method, headers: HEADERS });
      expect(res.status, method).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
    for (const path of ["/", "/api/trips", "/health", "/mcp/x"]) {
      const res = await app.request(path);
      expect(res.status, path).toBe(404);
      expect((await res.json()).error).toBe("Risorsa non trovata");
    }
  });

  it("rejects bodies over 1 MB", async () => {
    const app = createMcpApp(db, { env: DEV });
    const res = await app.request("/mcp", {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: { pad: "x".repeat(1_100_000) } }),
    });
    expect(res.status).toBe(413);
  });

  it("dev actor only for loopback hosts", async () => {
    const app = createMcpApp(db, { env: DEV, allowedHosts: ["example.ts.net", "127.0.0.1", "localhost", "[::1]:3001"] });
    const post = (url: string) =>
      app.request(url, { method: "POST", headers: HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) });
    expect((await post("https://example.ts.net/mcp")).status).toBe(401);
    for (const url of ["http://127.0.0.1:3001/mcp", "http://localhost:9999/mcp", "http://[::1]:3001/mcp"])
      expect((await post(url)).status, url).toBe(200);
  });

  it("rejects JSON-RPC batches in Italian", async () => {
    const app = createMcpApp(db, { env: DEV });
    const res = await app.request("/mcp", {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }]),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("Richieste multiple non supportate");
  });

  it("auth is checked before the body is read", async () => {
    const app = createMcpApp(db, { env: { NODE_ENV: "production" } });
    const res = await app.request("/mcp", { method: "POST", headers: HEADERS, body: "x".repeat(1_100_000) });
    expect(res.status).toBe(401);
  });

  it("default host allow-list is loopback only", async () => {
    const app = createMcpApp(db, { env: DEV });
    const res = await app.request("http://evil.example/mcp", {
      method: "POST", headers: HEADERS, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(res.status).toBe(403);
  });

  it("foreign Origin is rejected, loopback Origin allowed", async () => {
    const app = createMcpApp(db, { env: DEV });
    const send = (origin: string) =>
      app.request("/mcp", {
        method: "POST", headers: { ...HEADERS, Origin: origin },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
      });
    expect((await send("https://evil.example")).status).toBe(403);
    expect((await send("http://localhost:5173")).status).toBe(200);
  });

  it("enforces allowed hosts when configured", async () => {
    const app = createMcpApp(db, { env: DEV, allowedHosts: ["127.0.0.1:3001"] });
    const bad = await app.request("http://evil.example/mcp", {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(bad.status).toBe(403);
    const good = await app.request("http://127.0.0.1:3001/mcp", {
      method: "POST",
      headers: HEADERS,
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    });
    expect(good.status).toBe(200);
  });

  describe("public host and dev actor guards", () => {
    const cfg = {
      nodeEnv: "production" as const, dbPath: "x", webListen: { path: "/run/cartoline/web.sock" }, mcpPort: 3001,
      publicUrl: "https://home-server.tail1234.ts.net", publicHost: "home-server.tail1234.ts.net", redirectUris: [],
    };
    const LIST = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    const post = (app: ReturnType<typeof createMcpApp>, url: string, headers: Record<string, string> = {}) =>
      app.request(url, { method: "POST", headers: { ...HEADERS, ...headers }, body: LIST });

    it("public host accepted, unknown host 403, foreign origin 403", async () => {
      const app = createMcpApp(db, { config: cfg });
      expect((await post(app, "https://home-server.tail1234.ts.net/mcp")).status).toBe(401);
      expect((await post(app, "https://home-server.tail1234.ts.net:8443/mcp")).status).toBe(401);
      expect((await post(app, "http://127.0.0.1:3001/mcp")).status).toBe(401);
      expect((await post(app, "https://evil.test/mcp")).status).toBe(403);
      expect((await post(app, "https://home-server.tail1234.ts.net/mcp", { Origin: "https://evil.test" })).status).toBe(403);
      expect((await post(app, "https://home-server.tail1234.ts.net/mcp", { Origin: "https://home-server.tail1234.ts.net" })).status).toBe(401);
      expect((await post(app, "https://home-server.tail1234.ts.net/mcp", { Origin: "http://localhost:5173" })).status).toBe(403);
    });

    it("host guard logs host_rejected without echoing the host", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        const app = createMcpApp(db, { config: cfg });
        await post(app, "https://evil.test/mcp");
        await post(app, "https://home-server.tail1234.ts.net/mcp", { Origin: "https://evil.test" });
        const lines = warn.mock.calls.map((c) => JSON.parse(c[0] as string));
        expect(lines).toEqual([
          { event: "host_rejected", reason: "host" },
          { event: "host_rejected", reason: "origin" },
        ]);
      } finally {
        warn.mockRestore();
      }
    });

    it("host_rejected is logged at most once a minute per reason, with the suppressed count", async () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        let t = Date.parse("2026-12-16T10:00:00Z");
        const app = createMcpApp(db, { config: cfg, now: () => new Date(t) });
        for (let i = 0; i < 50; i++) await post(app, "https://evil.test/mcp");
        await post(app, "https://home-server.tail1234.ts.net/mcp", { Origin: "https://evil.test" });
        const lines = () => warn.mock.calls.map((c) => JSON.parse(c[0] as string));
        expect(lines()).toEqual([
          { event: "host_rejected", reason: "host" },
          { event: "host_rejected", reason: "origin" },
        ]);
        t += 61_000;
        await post(app, "https://evil.test/mcp");
        expect(lines()[2]).toEqual({ event: "host_rejected", reason: "host", suppressed: 49 });
      } finally {
        warn.mockRestore();
      }
    });

    it("dev actor refused with x-forwarded-for", async () => {
      const app = createMcpApp(db, { env: DEV });
      expect((await post(app, "http://127.0.0.1:3001/mcp")).status).toBe(200);
      expect((await post(app, "http://127.0.0.1:3001/mcp", { "X-Forwarded-For": "1.2.3.4" })).status).toBe(401);
    });

    it("dev actor refused with tailscale-funnel-request", async () => {
      const app = createMcpApp(db, { env: DEV });
      expect((await post(app, "http://127.0.0.1:3001/mcp", { "Tailscale-Funnel-Request": "?1" })).status).toBe(401);
    });

    it("config drives the dev actor", async () => {
      const dev = { ...cfg, nodeEnv: "development" as const, mcpDevUser: "antonio" };
      expect((await post(createMcpApp(db, { config: dev }), "http://127.0.0.1:3001/mcp")).status).toBe(200);
      expect((await post(createMcpApp(db, { config: { ...dev, nodeEnv: "production" } }), "http://127.0.0.1:3001/mcp")).status).toBe(401);
    });
  });
});
