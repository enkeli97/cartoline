import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Config } from "../../src/server/config.js";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { createMcpApp } from "../../src/server/mcp/http.js";
import { setPassword } from "../../src/server/oauth/password.js";
import { runImport } from "../../scripts/import-dublino/main.js";

function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? tsFiles(p) : p.endsWith(".ts") ? [p] : [];
  });
}

describe("no request logging", () => {
  it("console is used only by logError, securityLog and the startup lines in main.ts", () => {
    const offenders: string[] = [];
    for (const file of tsFiles("src/server")) {
      const rel = relative("src/server", file);
      if (rel === "log.ts" || rel === "main.ts") continue; // pinned below
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, i) => {
          if (/\bconsole\s*\./.test(line)) offenders.push(`${rel}:${i + 1}`);
        });
    }
    expect(offenders).toEqual([]);
  });

  it("main.ts writes only its startup lines, the config and startup errors and the pruning summary", () => {
    const calls = readFileSync("src/server/main.ts", "utf8")
      .split("\n")
      .filter((l) => /\bconsole\s*\./.test(l))
      .map((l) => l.trim());
    expect(calls).toEqual([
      "console.error(`Errore di configurazione: ${err.message}`);",
      "if (deleted > 0) console.log(`Storico sfoltito: ${trips} viaggi, ${deleted} revisioni`);",
      "console.log(`Cartoline in ascolto su ${\"path\" in web ? `unix:${web.path}` : `http://127.0.0.1:${web.port}`}`);",
      "console.log(`MCP in ascolto su http://127.0.0.1:${config.mcpPort}/mcp`);",
      "console.error(`Avvio non riuscito: ${err.message}`);",
      "if (config.publicUrl) console.log(`Indirizzo pubblico: ${config.publicUrl}`);",
    ]);
  });

  it("log.ts uses console only inside securityLog and logError", () => {
    const src = readFileSync("src/server/log.ts", "utf8");
    expect(src.match(/\bconsole\s*\.\w+\(/g)).toEqual(["console.warn(", "console.error("]);
  });
});

const PUB = "https://home-server.tail1234.ts.net";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const PASS = "una-password-molto-segreta";
const WRONG = "password-sbagliata-segreta";
const NOTE = "testo-della-nota-riservato";
const VERIFIER = "s".repeat(43);
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const CFG: Config = {
  nodeEnv: "production", dbPath: "x", webListen: { path: "/run/cartoline/web.sock" }, mcpPort: 3001,
  publicUrl: PUB, publicHost: "home-server.tail1234.ts.net", redirectUris: [REDIRECT],
};

describe("runtime: nothing secret reaches the console", () => {
  let dir: string;
  let db: Db;
  const out: string[] = [];
  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), "cartoline-nolog-"));
    const dbPath = join(dir, "t.db");
    runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
    db = openDb(dbPath);
    await setPassword(db, "antonio", PASS);
    out.length = 0;
    for (const m of ["log", "info", "warn", "error", "debug"] as const)
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => void out.push(args.map(String).join(" ")));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    closeDb(db);
    rmSync(dir, { recursive: true, force: true });
  });

  it("a full OAuth flow and an MCP call log no password, token, code or body text", async () => {
    const app = createMcpApp(db, { config: CFG });
    const xff = { "x-forwarded-for": "203.0.113.9" };
    const form = { "content-type": "application/x-www-form-urlencoded", ...xff };
    const reg = await app.request(`${PUB}/oauth/register`, {
      method: "POST",
      headers: { "content-type": "application/json", ...xff },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }),
    });
    const clientId = ((await reg.json()) as { client_id: string }).client_id;
    const q = new URLSearchParams({
      response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: CHALLENGE,
      code_challenge_method: "S256", state: "stato", resource: `${PUB}/mcp`,
    });
    const page = await (await app.request(`${PUB}/oauth/authorize?${q}`, { headers: xff })).text();
    const rid = page.match(/name="request_id" value="([^"]+)"/)![1]!;
    const login = (password: string) =>
      app.request(`${PUB}/oauth/authorize`, {
        method: "POST", headers: { ...form, origin: PUB },
        body: new URLSearchParams({ request_id: rid, username: "antonio", password }).toString(),
      });
    expect((await login(WRONG)).status).toBe(401);
    const ok = await login(PASS);
    expect(ok.status).toBe(302);
    const code = new URL(ok.headers.get("location")!).searchParams.get("code")!;
    const tr = await app.request(`${PUB}/oauth/token`, {
      method: "POST", headers: form,
      body: new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: VERIFIER }).toString(),
    });
    const tok = (await tr.json()) as { access_token: string; refresh_token: string };
    expect(tok.access_token).toBeTruthy();
    const mcp = (auth: string, body: string) =>
      app.request(`${PUB}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", Authorization: `Bearer ${auth}`, ...xff },
        body,
      });
    const call = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "add_note", arguments: { tripId: "dublino-2026", body: NOTE } } });
    expect((await mcp(tok.access_token, call)).status).toBe(200);
    expect((await mcp(`${tok.access_token}x`, call)).status).toBe(401);
    await mcp(tok.access_token, `{"broken": "${NOTE}"`);
    // A replayed code (revokes the grant) also goes through the logging paths.
    await app.request(`${PUB}/oauth/token`, {
      method: "POST", headers: form,
      body: new URLSearchParams({ grant_type: "authorization_code", client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: VERIFIER }).toString(),
    });

    const all = out.join("\n");
    for (const secret of [PASS, WRONG, tok.access_token, tok.refresh_token, code, NOTE, VERIFIER, rid])
      expect(all, secret.slice(0, 6)).not.toContain(secret);
  });
});
