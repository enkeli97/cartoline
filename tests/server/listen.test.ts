import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { request, type Server } from "node:http";
import { connect, createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb } from "../../src/server/db/index.js";
import { createWebApp } from "../../src/server/http/app.js";
import { listen, ListenError } from "../../src/server/listen.js";
import { upsertUser } from "../../src/server/users.js";

let dir: string;
let sock: string;
const servers: { close(): unknown }[] = [];
const children: ChildProcess[] = [];

beforeEach(() => {
  // Short prefix: macOS allows about 104 bytes for a socket path.
  dir = mkdtempSync(join(tmpdir(), "ct-sock-"));
  sock = join(dir, "web.sock");
});
afterEach(() => {
  for (const c of children.splice(0)) c.kill("SIGKILL");
  for (const s of servers.splice(0)) s.close();
  rmSync(dir, { recursive: true, force: true });
});

type Reply = { status: number; body: string };
function get(path: string, headers: Record<string, string> = {}, method = "GET", body?: string): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: sock, path, method, headers: { Host: "localhost", ...headers } }, (res) => {
      let text = "";
      res.setEncoding("utf8").on("data", (d: string) => (text += d)).on("end", () => resolve({ status: res.statusCode!, body: text }));
    });
    req.on("error", reject).end(body);
  });
}
const hello = () => new Response("ciao");
async function open(target: { path: string } | { port: number }): Promise<Server> {
  const s = await listen(hello, target);
  servers.push(s);
  return s;
}

/** Leaves a socket file with no process behind it, as a crash does. */
function leaveStaleSocket(path: string): void {
  const code = `require("node:net").createServer().listen(${JSON.stringify(path)}, () => process.kill(process.pid, "SIGKILL"))`;
  spawnSync(process.execPath, ["-e", code]);
  expect(lstatSync(path).isSocket()).toBe(true);
}

describe("listen on a unix socket", () => {
  it("serves HTTP on the socket only, closed to group and others even with umask 0", async () => {
    const before = process.umask(0);
    try {
      const s = await open({ path: sock });
      expect(s.address()).toBe(sock);
      expect(process.umask()).toBe(0); // restored
    } finally {
      process.umask(before);
    }
    expect(statSync(sock).mode & 0o077).toBe(0);
    expect(await get("/")).toEqual({ status: 200, body: "ciao" });
  });

  it("replaces a socket left behind by a crash", async () => {
    leaveStaleSocket(sock);
    await open({ path: sock });
    expect((await get("/")).status).toBe(200);
  });

  it("refuses a socket that another process is serving, and leaves it working", async () => {
    await open({ path: sock });
    await expect(listen(hello, { path: sock })).rejects.toThrow(/già in uso/);
    expect((await get("/")).status).toBe(200);
  });

  it("never removes anything that is not a socket", async () => {
    writeFileSync(sock, "dati");
    await expect(listen(hello, { path: sock })).rejects.toThrow(ListenError);
    expect(readFileSync(sock, "utf8")).toBe("dati");
    // A symlink is not followed, not even to a stale socket.
    const real = join(dir, "r.sock");
    const link = join(dir, "l.sock");
    leaveStaleSocket(real);
    symlinkSync(real, link);
    await expect(listen(hello, { path: link })).rejects.toThrow(/non è un socket/);
    expect(existsSync(real)).toBe(true);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
  });

  it.skipIf(process.getuid?.() === 0)("reports a directory it cannot read or clean as a ListenError", async () => {
    leaveStaleSocket(sock);
    for (const mode of [0o000, 0o500]) {
      chmodSync(dir, mode);
      try {
        const err = await listen(hello, { path: sock }).catch((e: unknown) => e);
        expect(err, mode.toString(8)).toBeInstanceOf(ListenError);
        expect((err as Error).message).toMatch(/EACCES/);
      } finally {
        chmodSync(dir, 0o700);
      }
    }
  });

  it("rejects when the directory is missing", async () => {
    await expect(listen(hello, { path: join(dir, "no", "web.sock") })).rejects.toThrow(/impossibile ascoltare/);
  });
});

describe("listen on TCP", () => {
  it("binds 127.0.0.1 and rejects a busy port", async () => {
    const busy = createServer().listen(0, "127.0.0.1");
    servers.push(busy);
    await new Promise((r) => busy.once("listening", r));
    await expect(listen(hello, { port: (busy.address() as AddressInfo).port })).rejects.toThrow(/EADDRINUSE/);
    const s = await open({ port: 0 });
    expect((s.address() as AddressInfo).address).toBe("127.0.0.1");
  });
});

describe("the web app behind tailscale serve on a unix socket", () => {
  // tailscaled sends Host: localhost to a unix target; the real host is in X-Forwarded-Host.
  const H = "home-server.tail1234.ts.net:8443";
  const proxied = { "X-Forwarded-Host": H, "X-Forwarded-For": "100.64.0.1", "X-Forwarded-Proto": "https", "Tailscale-User-Login": "antonio@example.com" };

  it("identifies the user and accepts writes only from the forwarded host", async () => {
    const db = openDb(join(dir, "t.db"));
    try {
      upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
      const app = createWebApp(db, { env: { NODE_ENV: "production" } });
      servers.push(await listen(app.fetch, { path: sock }));
      expect((await get("/health")).status).toBe(200);
      expect((await get("/api/me")).status).toBe(401);
      // A tagged node (home-server calling its own :8443): proxied, but without a login.
      const { "Tailscale-User-Login": _login, ...tagged } = proxied;
      expect((await get("/api/me", tagged)).status).toBe(401);
      expect(JSON.parse((await get("/api/me", proxied)).body)).toMatchObject({ id: "antonio" });

      const write = (origin: string) =>
        get("/api/trips/nessuno/notes", { ...proxied, "Content-Type": "application/json", Origin: origin }, "POST", JSON.stringify({ stopId: null, body: "x" }));
      expect((await write(`https://${H}`)).status).toBe(404); // past the guard: the trip does not exist
      expect((await write("https://evil.example")).status).toBe(403);
      expect((await write("http://localhost")).status).toBe(403);
    } finally {
      closeDb(db);
    }
  });
});

describe("server process", () => {
  async function freePort(): Promise<number> {
    const s = createServer().listen(0, "127.0.0.1");
    await new Promise((r) => s.once("listening", r));
    const { port } = s.address() as AddressInfo;
    await new Promise((r) => s.close(r));
    return port;
  }
  function run(env: Record<string, string>) {
    const child = spawn(process.execPath, ["--import", "tsx", "src/server/main.ts"], {
      env: {
        PATH: process.env.PATH, NODE_ENV: "production", CARTOLINE_DB: join(dir, "p.db"),
        CARTOLINE_PUBLIC_URL: "https://home-server.tail1234.ts.net", ...env,
      },
    });
    children.push(child);
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    const exit = new Promise<number | null>((r) => child.once("exit", (code) => r(code)));
    const ready = async () => {
      for (let i = 0; i < 200 && !out.includes("Cartoline in ascolto"); i++) await new Promise((r) => setTimeout(r, 50));
      // MCP first: once the web app answers /health, both listeners are up.
      expect(out).toMatch(/MCP in ascolto[\s\S]*Cartoline in ascolto/);
    };
    return { child, exit, ready, output: () => out };
  }
  const refused = (port: number) =>
    new Promise<boolean>((r) => {
      const c = connect(port, "127.0.0.1").once("connect", () => (c.destroy(), r(false))).once("error", () => r(true));
    });

  it("production serves the web app on the socket, MCP on TCP, and restarts after a kill", async () => {
    const mcpPort = await freePort();
    const env = { CARTOLINE_WEB_SOCKET: sock, MCP_PORT: String(mcpPort) };
    const first = run(env);
    await first.ready();
    expect((await get("/health")).status).toBe(200);
    expect(first.output()).toContain(`Cartoline in ascolto su unix:${sock}`);
    first.child.kill("SIGKILL");
    await first.exit;
    expect(existsSync(sock)).toBe(true);
    expect(await refused(mcpPort)).toBe(true);
    const second = run(env);
    await second.ready();
    expect((await get("/health")).status).toBe(200);
  });

  it("exits with 1 when either listener cannot start", async () => {
    const busy = createServer().listen(0, "127.0.0.1");
    servers.push(busy);
    await new Promise((r) => busy.once("listening", r));
    const mcpBusy = run({ CARTOLINE_WEB_SOCKET: sock, MCP_PORT: String((busy.address() as AddressInfo).port) });
    expect(await mcpBusy.exit).toBe(1);
    expect(mcpBusy.output()).toMatch(/Avvio non riuscito: .*EADDRINUSE/);
    expect(existsSync(sock)).toBe(false);

    const file = join(dir, "file");
    writeFileSync(file, "x");
    const webBad = run({ CARTOLINE_WEB_SOCKET: file, MCP_PORT: String(await freePort()) });
    expect(await webBad.exit).toBe(1);
    expect(webBad.output()).toMatch(/Avvio non riuscito: .*non è un socket/);
  });
});
