import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../../src/server/config.js";

const SOCK = "/run/cartoline/web.sock";
const PROD = {
  NODE_ENV: "production", CARTOLINE_DB: "/data/v.db", CARTOLINE_PUBLIC_URL: "https://home-server.tail1234.ts.net", CARTOLINE_WEB_SOCKET: SOCK,
};

describe("loadConfig", () => {
  it("applies defaults outside production", () => {
    const c = loadConfig({ CARTOLINE_DB: "x.db" });
    expect(c).toMatchObject({
      nodeEnv: "development", dbPath: "x.db", webListen: { port: 3000 }, mcpPort: 3001,
      publicUrl: null, publicHost: null, redirectUris: ["https://claude.ai/api/mcp/auth_callback", "https://claude.com/api/mcp/auth_callback"],
    });
  });

  it("requires CARTOLINE_DB and valid ports", () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
    for (const bad of ["0", "65536", "abc", "3000.5", "-1"]) {
      expect(() => loadConfig({ CARTOLINE_DB: "x", PORT: bad }), bad).toThrow(ConfigError);
      expect(() => loadConfig({ CARTOLINE_DB: "x", MCP_PORT: bad }), bad).toThrow(ConfigError);
    }
    expect(loadConfig({ CARTOLINE_DB: "x", PORT: "8080", MCP_PORT: "9090" })).toMatchObject({ webListen: { port: 8080 }, mcpPort: 9090 });
  });

  it("production listens on the unix socket and refuses TCP for the web app", () => {
    expect(loadConfig(PROD)).toMatchObject({ webListen: { path: SOCK }, mcpPort: 3001 });
    expect(() => loadConfig({ ...PROD, CARTOLINE_WEB_SOCKET: undefined })).toThrow(/in produzione CARTOLINE_WEB_SOCKET/);
    expect(() => loadConfig({ ...PROD, CARTOLINE_WEB_SOCKET: "" })).toThrow(/in produzione CARTOLINE_WEB_SOCKET/);
    expect(() => loadConfig({ ...PROD, CARTOLINE_WEB_SOCKET: undefined, PORT: "3000" })).toThrow(/in produzione CARTOLINE_WEB_SOCKET/);
    expect(() => loadConfig({ ...PROD, PORT: "3000" })).toThrow(/PORT e CARTOLINE_WEB_SOCKET/);
  });

  it("outside production the socket is optional, and never mixed with PORT", () => {
    expect(loadConfig({ CARTOLINE_DB: "x", CARTOLINE_WEB_SOCKET: "/tmp/w.sock" }).webListen).toEqual({ path: "/tmp/w.sock" });
    expect(() => loadConfig({ CARTOLINE_DB: "x", CARTOLINE_WEB_SOCKET: "/tmp/w.sock", PORT: "3000" })).toThrow(/PORT e CARTOLINE_WEB_SOCKET/);
  });

  it("the socket must be an absolute path short enough for the system", () => {
    for (const bad of ["web.sock", "./web.sock", "unix:/run/x.sock", "/run/cartoline/", `/${"a".repeat(103)}`, `/${"è".repeat(52)}`])
      expect(() => loadConfig({ CARTOLINE_DB: "x", CARTOLINE_WEB_SOCKET: bad }), bad).toThrow(/CARTOLINE_WEB_SOCKET deve/);
    expect(loadConfig({ CARTOLINE_DB: "x", CARTOLINE_WEB_SOCKET: `/${"a".repeat(102)}` }).webListen).toHaveProperty("path");
  });

  it("production refuses dev users", () => {
    expect(() => loadConfig({ ...PROD, CARTOLINE_DEV_USER: "antonio" })).toThrow(/CARTOLINE_DEV_USER/);
    expect(() => loadConfig({ ...PROD, CARTOLINE_MCP_DEV_USER: "antonio" })).toThrow(/CARTOLINE_MCP_DEV_USER/);
    expect(loadConfig({ NODE_ENV: "development", CARTOLINE_DB: "x", CARTOLINE_DEV_USER: "antonio", CARTOLINE_MCP_DEV_USER: "antonio" }))
      .toMatchObject({ devUser: "antonio", mcpDevUser: "antonio" });
  });

  it("production requires https public url without path", () => {
    expect(() => loadConfig({ ...PROD, CARTOLINE_PUBLIC_URL: undefined })).toThrow(/CARTOLINE_PUBLIC_URL/);
    for (const bad of ["http://h.ts.net", "https://h.ts.net/mcp", "https://h.ts.net/x/", "https://h.ts.net?a=1", "https://h.ts.net#f", "nope"])
      expect(() => loadConfig({ ...PROD, CARTOLINE_PUBLIC_URL: bad }), bad).toThrow(ConfigError);
    const c = loadConfig({ ...PROD, CARTOLINE_PUBLIC_URL: "https://Home-Server.tail1234.ts.net/" });
    expect(c.publicUrl).toBe("https://home-server.tail1234.ts.net");
    expect(c.publicHost).toBe("home-server.tail1234.ts.net");
  });

  it("parses redirect uris and requires https in production", () => {
    const c = loadConfig({ ...PROD, CARTOLINE_OAUTH_REDIRECTS: " https://a.example/cb , ,https://b.example/cb," });
    expect(c.redirectUris).toEqual(["https://a.example/cb", "https://b.example/cb"]);
    expect(() => loadConfig({ ...PROD, CARTOLINE_OAUTH_REDIRECTS: " , " })).toThrow(/CARTOLINE_OAUTH_REDIRECTS/);
    expect(() => loadConfig({ ...PROD, CARTOLINE_OAUTH_REDIRECTS: "http://localhost:1/cb" })).toThrow(/https/);
    expect(loadConfig({ CARTOLINE_DB: "x", CARTOLINE_OAUTH_REDIRECTS: "http://localhost:1/cb" }).redirectUris).toEqual(["http://localhost:1/cb"]);
  });

  it("error messages are Italian and do not echo values", () => {
    const run = () => loadConfig({ ...PROD, CARTOLINE_DEV_USER: "segretissimo" });
    expect(run).toThrow(ConfigError);
    expect(run).toThrow(/produzione/);
    expect(run).not.toThrow(/segretissimo/);
  });

  it("NODE_ENV is strict: unknown values fail closed", () => {
    for (const bad of ["Production", "prod", " production", "staging"])
      expect(() => loadConfig({ CARTOLINE_DB: "x", NODE_ENV: bad }), bad).toThrow(/NODE_ENV/);
    expect(loadConfig({ CARTOLINE_DB: "x" }).nodeEnv).toBe("development");
    expect(loadConfig({ CARTOLINE_DB: "x", NODE_ENV: "" }).nodeEnv).toBe("development");
    expect(loadConfig({ CARTOLINE_DB: "x", NODE_ENV: "test" }).nodeEnv).toBe("test");
  });

  it("public url rejects userinfo", () => {
    for (const bad of ["https://u@h.ts.net", "https://u:p@h.ts.net"])
      expect(() => loadConfig({ ...PROD, CARTOLINE_PUBLIC_URL: bad }), bad).toThrow(ConfigError);
  });

  it("production redirects reject loopback, ip literals, fragments and userinfo", () => {
    for (const bad of [
      "https://localhost/cb", "https://localhost./cb", "https://LOCALHOST../cb", "https://a.localhost./cb", "https://127.0.0.1./cb", "https://127.0.0.1/cb", "https://127.5.5.5/cb", "https://[::1]/cb",
      "https://10.0.0.1/cb", "https://[2001:db8::1]/cb", "https://a.example/cb#x", "https://u:p@a.example/cb", "https://u@a.example/cb",
    ])
      expect(() => loadConfig({ ...PROD, CARTOLINE_OAUTH_REDIRECTS: bad }), bad).toThrow(ConfigError);
    expect(loadConfig({ ...PROD, CARTOLINE_OAUTH_REDIRECTS: "https://claude.ai/api/mcp/auth_callback?x=1" }).redirectUris).toHaveLength(1);
  });
});
