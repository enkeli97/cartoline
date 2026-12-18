import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../../src/server/config.js";

// Static checks on deploy/: the scripts are run by Antonio on the server, never by tests,
// so these tests read them, lint them, and run them only in dry-run mode against stubs.

const DEPLOY = "deploy";
const read = (name: string) => readFileSync(join(DEPLOY, name), "utf8");
const SCRIPTS = [
  "preflight.sh",
  "install-node.sh",
  "setup-server.sh",
  "tailscale.sh",
  "loopback-guard.sh",
  "deploy.sh",
  "verify-runtime.sh",
  "cartoline-admin.sh",
  "mac-backup.sh",
];
const MUTATING = ["install-node.sh", "setup-server.sh", "tailscale.sh", "loopback-guard.sh", "deploy.sh", "mac-backup.sh"];
const STUBS = ["sudo", "systemctl", "tailscale", "useradd", "usermod", "apt-get", "ssh", "rsync", "npm", "curl", "install", "ln", "chown", "chmod", "nft", "rm"];

/** Every text file git knows about (tracked or new and not ignored). */
function repoFiles(): string[] {
  return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => f && existsSync(f) && !/\.(png|jpg|jpeg|webp|ico|woff2?|db)$/.test(f));
}

/** Joins shell line continuations (`\` at end of line). */
const joinContinuations = (text: string) => text.replace(/\\\n\s*/g, " ");

/** Arguments of every `tailscale funnel …` invocation in a text (up to a backtick, newline or shell separator). */
function funnelInvocations(text: string): string[] {
  return [...joinContinuations(text).matchAll(/tailscale\s+funnel\b([^`\n;&|)"]*)/g)].map((m) => m[1]!.trim());
}

/** The web app's socket: tailnet only, never in a funnel command. */
const SOCKET = "/run/cartoline/web.sock";
/** Anything that would publish the web app: its socket, any unix target, its old port, its HTTPS port. */
const WEB_APP = /3000|8443|unix:|\.sock\b/;

/** Non-comment lines of a shell script. */
function codeLines(script: string): string[] {
  return script.split("\n").filter((l) => !/^\s*#/.test(l));
}

describe("tailscale publishing", () => {
  it("no funnel line mentions the web app (socket, unix target, 3000 or 8443)", () => {
    const offenders: string[] = [];
    for (const file of repoFiles()) {
      for (const args of funnelInvocations(readFileSync(file, "utf8")))
        if (WEB_APP.test(args)) offenders.push(`${file}: tailscale funnel ${args}`);
    }
    expect(offenders).toEqual([]);
  });

  it("no deploy script line that calls tailscale (or a $TS-style variable) with funnel mentions the web app", () => {
    const offenders: string[] = [];
    for (const name of SCRIPTS)
      for (const line of codeLines(joinContinuations(read(name))))
        if (/tailscale|\$\{?TS\w*\b/.test(line) && /\bfunnel\b/.test(line) && WEB_APP.test(line)) offenders.push(`${name}: ${line.trim()}`);
    expect(offenders).toEqual([]);
  });

  it("the scanner sees through line continuations", () => {
    // Built from pieces so that the repo-wide scan does not flag this file.
    for (const target of ["http://127.0.0.1:3000", `unix:${SOCKET}`]) {
      const sample = ["sudo tailscale", "funnel --bg \\\n  --https=443 " + target].join(" ");
      expect(funnelInvocations(sample)[0]).toMatch(WEB_APP);
    }
  });

  it("exactly one funnel up command, to 127.0.0.1:3001 on 443", () => {
    const lines = codeLines(read("tailscale.sh")).filter((l) => /tailscale\s+funnel\b/.test(l));
    const up = lines.filter((l) => !/\b(off|status)\b/.test(l));
    expect(up).toHaveLength(1);
    expect(up[0]).toMatch(/tailscale funnel --bg --https=443 http:\/\/127\.0\.0\.1:3001\s*$/);
    // The only other funnel invocations are status and off on 443.
    for (const l of lines.filter((x) => x !== up[0])) expect(l).toMatch(/tailscale funnel (status|--https=443 off)\s*$/);
    // No other script under deploy/ changes funnel.
    for (const name of SCRIPTS.filter((s) => s !== "tailscale.sh"))
      for (const args of funnelInvocations(codeLines(read(name)).join("\n"))) expect(args).toMatch(/^status\b/);
  });

  it("the web app socket is published only by the serve --https=8443 line", () => {
    const lines = codeLines(read("tailscale.sh")).filter((l) => /tailscale\s+serve\b/.test(l) && /--bg/.test(l));
    expect(lines).toHaveLength(1);
    // Exact syntax of Tailscale 1.106.5: "unix:" and the path, without "//".
    expect(lines[0]).toMatch(/tailscale serve --bg --https=8443 unix:\/run\/cartoline\/web\.sock\s*$/);
  });
});

describe("systemd unit and env file", () => {
  const unit = () => read("cartoline.service");
  const directives = () =>
    unit()
      .split("\n")
      .filter((l) => /^\w+=/.test(l))
      .map((l) => l.trim());

  it("unit runs as cartoline with NODE_ENV from env file, UMask 0077, no DEV_USER", () => {
    const d = directives();
    expect(d).toContain("User=cartoline");
    expect(d).toContain("Group=cartoline");
    expect(d).toContain("EnvironmentFile=/etc/cartoline/env");
    // Pinned in the unit too: an unset NODE_ENV means development in loadConfig.
    expect(d).toContain("Environment=NODE_ENV=production");
    expect(d).toContain("UMask=0077");
    expect(d).toContain("WorkingDirectory=/opt/cartoline/current");
    expect(d).toContain("NoNewPrivileges=yes");
    expect(d).toContain("ProtectSystem=strict");
    expect(d).toContain("ReadWritePaths=/media/hdd-data/cartoline");
    expect(d).toContain("RequiresMountsFor=/media/hdd-data/cartoline");
    // /run/cartoline exists, closed to everyone but cartoline and root, before the app creates its socket (#59).
    expect(d).toContain("RuntimeDirectory=cartoline");
    expect(d).toContain("RuntimeDirectoryMode=0700");
    expect(d.find((l) => l.startsWith("RestrictAddressFamilies="))).toMatch(/\bAF_UNIX\b/);
    // The HDD is exFAT with gid hdd-data: the group is the only way in (#66).
    expect(d).toContain("SupplementaryGroups=hdd-data");
    expect(d).toContain("Restart=on-failure");
    expect(d).toContain("ConditionPathExists=/opt/cartoline/current/dist/node/src/server/main.js");
    for (const x of [
      "IPAddressDeny=any",
      "IPAddressAllow=localhost",
      "CapabilityBoundingSet=",
      "RestrictNamespaces=yes",
      "LockPersonality=yes",
      "RestrictRealtime=yes",
      "RestrictSUIDSGID=yes",
      "ProtectKernelLogs=yes",
      "ProtectClock=yes",
      "ProtectHostname=yes",
      "ProtectProc=invisible",
      "SystemCallArchitectures=native",
      "SystemCallFilter=@system-service",
      "StartLimitIntervalSec=300",
      "StartLimitBurst=5",
    ])
      expect(d).toContain(x);
    // V8 needs writable+executable memory for its JIT.
    expect(unit()).not.toMatch(/MemoryDenyWriteExecute/);
    expect(unit()).not.toMatch(/DEV_USER/);
    expect(unit()).not.toMatch(/0\.0\.0\.0/);
  });

  it("ExecStart forces NODE_ENV=production and runs the same entry point as npm start", () => {
    const start = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: { start: string } }).scripts.start;
    expect(start).toBe("node dist/node/src/server/main.js");
    expect(directives()).toContain("ExecStart=/usr/bin/env NODE_ENV=production /usr/bin/node dist/node/src/server/main.js");
  });

  it("env.example has NODE_ENV=production and no DEV_USER", () => {
    const env = read("env.example");
    const vars = env.split("\n").filter((l) => /^[A-Z_]+=/.test(l));
    expect(vars).toContain("NODE_ENV=production");
    expect(vars).toContain("CARTOLINE_DB=/media/hdd-data/cartoline/cartoline.db");
    expect(vars).toContain(`CARTOLINE_WEB_SOCKET=${SOCKET}`);
    expect(vars.some((v) => v.startsWith("PORT="))).toBe(false);
    expect(vars).toContain("MCP_PORT=3001");
    expect(vars).toContain("CARTOLINE_OAUTH_REDIRECTS=https://claude.ai/api/mcp/auth_callback");
    expect(vars.some((v) => /^CARTOLINE_PUBLIC_URL=https:\/\/home-server\./.test(v))).toBe(true);
    expect(codeLines(env).join("\n")).not.toMatch(/DEV_USER/);
  });

  it("env.example is a configuration that production accepts", () => {
    const env = Object.fromEntries(
      read("env.example").split("\n").filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
    );
    const config = loadConfig({ ...env, CARTOLINE_PUBLIC_URL: "https://home-server.example.ts.net" });
    expect(config).toMatchObject({ nodeEnv: "production", webListen: { path: SOCKET }, mcpPort: 3001 });
  });

  it("every file names the same socket", () => {
    for (const f of ["env.example", "tailscale.sh", "tailscale-check.mjs", "deploy.sh", "preflight.sh", "setup-server.sh"]) {
      const named = read(f).match(/\/run\/cartoline\/[\w.-]+/g) ?? [];
      expect([...new Set(named)], f).toEqual([SOCKET]);
    }
  });
});

describe("scripts", () => {
  let stubDir: string;
  let log: string;

  beforeAll(() => {
    stubDir = mkdtempSync(join(tmpdir(), "cartoline-stubs-"));
    mkdirSync(join(stubDir, "bin"));
    log = join(stubDir, "calls.log");
    for (const name of STUBS) {
      const p = join(stubDir, "bin", name);
      writeFileSync(p, `#!/bin/sh\necho "${name} $*" >> "$STUB_LOG"\nexit 0\n`);
      chmodSync(p, 0o755);
    }
  });
  afterAll(() => rmSync(stubDir, { recursive: true, force: true }));

  function runStubbed(script: string, args: string[]) {
    writeFileSync(log, "");
    const res = spawnSync("bash", [join(DEPLOY, script), ...args], {
      encoding: "utf8",
      env: { PATH: `${join(stubDir, "bin")}:/usr/bin:/bin`, STUB_LOG: log, HOME: stubDir, LANG: "C" },
      timeout: 20_000,
    });
    return { ...res, calls: readFileSync(log, "utf8").trim() };
  }

  it.each(SCRIPTS)("%s starts with bash shebang and strict mode", (name) => {
    const s = read(name);
    expect(s.startsWith("#!/usr/bin/env bash\n")).toBe(true);
    expect(s).toMatch(/^set -euo pipefail$/m);
  });

  it.each(SCRIPTS)("%s --help prints Italian usage and calls nothing", (name) => {
    const r = runStubbed(name, ["--help"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/Uso:/);
    expect(r.calls).toBe("");
  });

  it.each(MUTATING)("every mutating script defaults to dry run: %s with no args calls nothing", (name) => {
    const r = runStubbed(name, []);
    expect(r.calls).toBe("");
    expect(r.error).toBeUndefined();
  });

  it.each(MUTATING)("%s dry run prints its plan", (name) => {
    const r = runStubbed(name, []);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/\[dry-run\]/);
  });

  it("cartoline-admin.sh checks its arguments, refuses other hosts and calls nothing there", () => {
    const none = runStubbed("cartoline-admin.sh", []);
    expect(none.status).toBe(2);
    expect(none.stderr).toMatch(/Uso:/);
    expect(runStubbed("cartoline-admin.sh", ["rm-everything"]).status).toBe(2);
    expect(runStubbed("cartoline-admin.sh", ["set-password", "--user", "antonio", "--stdin"]).status).toBe(2);
    expect(runStubbed("cartoline-admin.sh", ["oauth-revoke", "--db", "/tmp/x.db"]).status).toBe(2);
    // This test never runs on home-server, so a valid command must stop at the host guard.
    const off = runStubbed("cartoline-admin.sh", ["db-backup"]);
    expect(off.status).toBe(1);
    expect(off.stderr).toMatch(/home-server/);
    for (const r of [none, off]) expect(r.calls).toBe("");
  });

  it("pre-deploy rotation runs as cartoline, never passes odd names to rm and keeps the newest 10", () => {
    const fn = /^rotate_pre_deploy\(\) \{[\s\S]*?^\}$/m.exec(read("cartoline-admin.sh"))?.[0];
    expect(fn).toBeDefined();
    expect(fn).not.toMatch(/^\s*rm\b/m); // every rm goes through sudo -u cartoline

    const root = mkdtempSync(join(tmpdir(), "cartoline-rot-"));
    try {
      const dir = join(root, "backups");
      const bin = join(root, "bin");
      mkdirSync(dir);
      mkdirSync(bin);
      const sudoLog = join(root, "sudo.log");
      const rmLog = join(root, "rm.log");
      // sudo stub: records the target user, then runs the command; rm stub: records its arguments NUL-separated.
      writeFileSync(join(bin, "sudo"), `#!/bin/sh\necho "$2" >> "${sudoLog}"\n[ "$1" = -u ] && shift 2\n[ "$1" = -- ] && shift\nexec "$@"\n`);
      writeFileSync(join(bin, "rm"), `#!/bin/sh\nfor a in "$@"; do printf '%s\\0' "$a" >> "${rmLog}"; done\nexec /bin/rm "$@"\n`);
      chmodSync(join(bin, "sudo"), 0o755);
      chmodSync(join(bin, "rm"), 0o755);

      const valid = Array.from({ length: 12 }, (_, i) => `pre-deploy-202601${String(i + 10).padStart(2, "0")}T120000Z-abcdef1.db`);
      const odd = [
        // Names cannot hold "/", but newlines used to split them into "..", other names, etc.
        "pre-deploy-x\n..\nsudoers\n.db",
        "pre-deploy-20260111T120000Z-abcdef1.db\nevil.db",
        "pre-deploy-zzzz.db",
        "pre-deploy-99999999T999999Z-NOTHEX.db",
        "pre-prune-2026-01-01.db",
        "manuale-20260101T000000Z.db",
      ];
      for (const f of [...valid, ...odd]) writeFileSync(join(dir, f), "x");

      const r = spawnSync("bash", ["-c", `${fn}\nrotate_pre_deploy "$1" 10`, "rotate", dir], {
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
      });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      const left = readdirSync(dir);
      // The two oldest valid backups are gone, everything else stays.
      expect(left.sort()).toEqual([...valid.slice(2), ...odd].sort());
      const rmArgs = readFileSync(rmLog, "utf8").split("\0").filter(Boolean);
      expect(rmArgs).toEqual(["-f", "--", join(dir, valid[1]!), "-f", "--", join(dir, valid[0]!)]);
      // find and rm both ran through sudo -u cartoline.
      expect(readFileSync(sudoLog, "utf8").trim().split("\n")).toEqual(["cartoline", "cartoline", "cartoline"]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("tailscale-check.mjs accepts only our ports and funnel on :443", () => {
    const run = (phase: string, cfg: unknown) =>
      spawnSync("node", [join(DEPLOY, "tailscale-check.mjs"), phase], { input: cfg === "" ? "" : JSON.stringify(cfg), encoding: "utf8" }).status;
    const H = "home-server.example.ts.net";
    const ours = {
      TCP: { "443": { HTTPS: true }, "8443": { HTTPS: true } },
      Web: {
        [`${H}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3001" } } },
        [`${H}:8443`]: { Handlers: { "/": { Proxy: `unix:${SOCKET}` } } },
      },
      AllowFunnel: { [`${H}:443`]: true },
    };
    expect(run("pre", "")).toBe(0);
    expect(run("pre", {})).toBe(0);
    expect(run("pre", ours)).toBe(0);
    expect(run("post", ours)).toBe(0);
    expect(run("post", {})).toBe(1);
    // Funnel on 8443 would publish the web app.
    expect(run("pre", { ...ours, AllowFunnel: { [`${H}:443`]: true, [`${H}:8443`]: true } })).toBe(1);
    expect(run("post", { ...ours, AllowFunnel: { [`${H}:443`]: true, [`${H}:8443`]: true } })).toBe(1);
    expect(run("post", { ...ours, AllowFunnel: {} })).toBe(1);
    // The web app on the public port, with or without funnel, and any other target on 8443:
    // the old TCP port (any local process could take it), another socket, a TCP forward to the socket.
    const proxy = (port: number, target: string) => ({ [`${H}:${port}`]: { Handlers: { "/": { Proxy: target } } } });
    for (const phase of ["pre", "post"]) {
      expect(run(phase, { ...ours, Web: { ...ours.Web, ...proxy(443, `unix:${SOCKET}`) } })).toBe(1);
      for (const t of ["http://127.0.0.1:3000", "unix:/run/other.sock", `unix://${SOCKET}`, `unix:${SOCKET}.old`, `http://unix:${SOCKET}`])
        expect(run(phase, { ...ours, Web: { ...ours.Web, ...proxy(8443, t) } }), `${phase} ${t}`).toBe(1);
      expect(run(phase, { ...ours, TCP: { ...ours.TCP, "8443": { TCPForward: `unix:${SOCKET}` } } })).toBe(1);
    }
    // Someone else's target on 443, or a TCP forward on 8443.
    expect(run("pre", { Web: { [`${H}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:8080" } } } } })).toBe(1);
    expect(run("pre", { TCP: { "8443": { TCPForward: "127.0.0.1:80" } } })).toBe(1);
    // Other ports are left alone, but the JSON shape must be known.
    expect(run("pre", { TCP: { "10000": { HTTPS: true } }, Web: { [`${H}:10000`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:9" } } } } })).toBe(0);
    expect(run("pre", { Services: {} })).toBe(1);
    expect(run("pre", { Web: { [`${H}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3001", Extra: 1 } } } } })).toBe(1);
    expect(spawnSync("node", [join(DEPLOY, "tailscale-check.mjs"), "pre"], { input: "not json", encoding: "utf8" }).status).toBe(1);
  });

  // Without the tag tailscaled adds the owner's login to requests that local processes of
  // home-server send to its own :8443 address (#59).
  const TAG = "tag:cartoline";
  const H59 = "home-server.example.ts.net";
  const BAD_STATUS: [string, string][] = [
    ["no tag", JSON.stringify({ Self: { HostName: "home-server" } })],
    ["another tag", JSON.stringify({ Self: { Tags: ["tag:cartoline2", "tag:server"] } })],
    ["only a peer has it", JSON.stringify({ Self: {}, Peer: { k: { Tags: [TAG] } } })],
    ["not a list", JSON.stringify({ Self: { Tags: TAG } })],
    ["no Self", JSON.stringify({ Tags: [TAG] })],
    ["null", "null"],
    ["empty", ""],
    ["not JSON", "errore"],
  ];
  const GOOD_STATUS = JSON.stringify({ Self: { Tags: ["tag:server", TAG] } });

  it("tailscale-check.mjs tag requires the tag of the policy example on this node", () => {
    expect(read("tailscale-acl.example.hujson")).toContain(`{"target": ["${TAG}"], "attr": ["funnel"]}`);
    const run = (input: string) => spawnSync("node", [join(DEPLOY, "tailscale-check.mjs"), "tag"], { input, encoding: "utf8" });
    expect(run(GOOD_STATUS).status).toBe(0);
    for (const [name, input] of BAD_STATUS) {
      const r = run(input);
      expect(r.status, name).toBe(1);
      expect(r.stderr, name).toMatch(/tag:cartoline/);
    }
  });

  // macOS checks every new executable at its first run (100-250 ms each), so the stubs are written
  // once and never changed; what varies comes from the environment. node is in its own directory,
  // so that a test can leave it out.
  let hsDir: string;
  beforeAll(() => {
    hsDir = mkdtempSync(join(tmpdir(), "cartoline-hs-"));
    const stubs: Record<string, string> = {
      uname: "echo Linux",
      hostname: "echo home-server",
      id: "echo 1000",
      ss: "exit 0",
      systemctl: "echo inactive",
      sudo: 'exec "$@"',
      tailscale: `echo "$*" >> "$HS_DATA/calls.log"\ncase "$1 $2" in\n"status "*) cat "$HS_DATA/status.json"; exit "$HS_EXIT";;\n"serve status") cat "$HS_DATA/serve.json";;\nesac`,
    };
    for (const d of ["bin", "node"]) mkdirSync(join(hsDir, d));
    for (const [name, body] of Object.entries(stubs)) {
      writeFileSync(join(hsDir, "bin", name), `#!/bin/sh\n${body}\n`);
      chmodSync(join(hsDir, "bin", name), 0o755);
    }
    symlinkSync(process.execPath, join(hsDir, "node", "node"));
  });
  afterAll(() => rmSync(hsDir, { recursive: true, force: true }));

  /** A PATH where this machine looks like home-server; `tailscale` answers with the given files. */
  function homeServer(status: string, tailscaleExit = 0, serveStatus?: string) {
    const root = mkdtempSync(join(hsDir, "data-"));
    writeFileSync(join(root, "calls.log"), "");
    writeFileSync(join(root, "status.json"), status);
    const serve = {
      TCP: { "443": { HTTPS: true }, "8443": { HTTPS: true } },
      Web: {
        [`${H59}:443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3001" } } },
        [`${H59}:8443`]: { Handlers: { "/": { Proxy: `unix:${SOCKET}` } } },
      },
      AllowFunnel: { [`${H59}:443`]: true },
    };
    writeFileSync(join(root, "serve.json"), serveStatus ?? JSON.stringify(serve));
    const data = { HS_DATA: root, HS_EXIT: String(tailscaleExit) };
    return {
      root,
      env: { PATH: `${hsDir}/node:${hsDir}/bin:/usr/bin:/bin`, ...data },
      envWithoutNode: { PATH: `${hsDir}/bin`, ...data },
      calls: () => readFileSync(join(root, "calls.log"), "utf8"),
    };
  }

  it("tailscale.sh up publishes nothing unless home-server has the tag", () => {
    const up = (status: string, exit = 0, serveStatus?: string) => {
      const hs = homeServer(status, exit, serveStatus);
      try {
        const r = spawnSync("bash", [join(DEPLOY, "tailscale.sh"), "up", "--apply"], { encoding: "utf8", env: hs.env });
        return { ...r, calls: hs.calls() };
      } finally {
        rmSync(hs.root, { recursive: true, force: true });
      }
    };
    const ok = up(GOOD_STATUS);
    expect(ok.stderr).toBe("");
    expect(ok.status).toBe(0);
    expect(ok.calls).toContain(`serve --bg --https=8443 unix:${SOCKET}`);
    for (const [name, status, exit] of [...BAD_STATUS.map(([n, s]) => [n, s, 0] as const), ["tailscale fails", GOOD_STATUS, 1] as const]) {
      const r = up(status, exit);
      expect(r.status, name).toBe(1);
      expect(r.stderr, name).toMatch(/tailscale-acl\.example\.hujson/);
      expect(r.calls, name).not.toMatch(/--bg/);
      // Already published without the tag: exposed right now.
      expect(r.stderr, name).toMatch(/subito.*deploy\/tailscale\.sh off --apply/);
    }
    const untagged = JSON.stringify({ Self: {} });
    const old = JSON.stringify({ Web: { [`${H59}:8443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } } } });
    expect(up(untagged, 0, old).stderr).toMatch(/off --apply/);
    for (const other of ["{}", JSON.stringify({ Web: { [`${H59}:8443`]: { Handlers: { "/": { Proxy: "http://127.0.0.1:9" } } } } })]) {
      const r = up(untagged, 0, other);
      expect(r.status).toBe(1);
      expect(r.stderr).not.toMatch(/off --apply/);
    }
  });

  it("preflight.sh FAILs unless home-server has the tag, also when it cannot tell", () => {
    const fn = /^check_tag\(\) \{[\s\S]*?^\}$/m.exec(read("preflight.sh"))?.[0];
    expect(fn).toBeDefined();
    expect(codeLines(read("preflight.sh")).some((l) => /^\s*check_tag$/.test(l))).toBe(true);
    const run = (status: string, opts: { exit?: number; node?: boolean; dir?: string } = {}) => {
      const hs = homeServer(status, opts.exit);
      try {
        const code = `set -euo pipefail\nok() { echo "OK $*"; }\nfail() { echo "FAIL $*"; }\nSCRIPT_DIR=${opts.dir ?? DEPLOY}\n${fn}\ncheck_tag`;
        return spawnSync("/bin/bash", ["-c", code], { encoding: "utf8", env: opts.node === false ? hs.envWithoutNode : hs.env }).stdout;
      } finally {
        rmSync(hs.root, { recursive: true, force: true });
      }
    };
    expect(run(GOOD_STATUS)).toMatch(/^OK /);
    for (const [name, status] of BAD_STATUS) expect(run(status), name).toMatch(/^FAIL /);
    expect(run(GOOD_STATUS, { exit: 1 })).toMatch(/^FAIL /);
    expect(run(GOOD_STATUS, { node: false })).toMatch(/^FAIL .*node/);
    // Only preflight.sh was copied to the server: one clear line, no Node stack trace.
    const alone = run(GOOD_STATUS, { dir: "/nonexistent" });
    expect(alone).toMatch(/^FAIL .*manca \/nonexistent\/tailscale-check\.mjs[^\n]*\n$/);
  });

  it("tailscale.sh checks the serve config before and after up, with sudo for status", () => {
    const code = codeLines(read("tailscale.sh")).join("\n");
    expect(code).toMatch(/check_serve pre/);
    expect(code).toMatch(/check_serve post/);
    expect(code).toMatch(/sudo tailscale serve status --json \| node "\$SCRIPT_DIR\/tailscale-check\.mjs"/);
    for (const m of code.matchAll(/^.*tailscale (serve|funnel) status.*$/gm)) expect(m[0]).toMatch(/sudo tailscale/);
  });

  it("loopback-guard.sh touches only table inet cartoline and never flushes the ruleset", () => {
    const s = read("loopback-guard.sh");
    expect(s).not.toMatch(/flush\s+ruleset/);
    expect(s).not.toMatch(/\bruleset\b/);
    const tables = [...codeLines(s).join("\n").matchAll(/\btable\s+`?(\w+\s+\w+)/g)].map((m) => m[1]!);
    expect(tables.length).toBeGreaterThan(0);
    for (const t of tables) expect(t).toBe("inet cartoline");
    expect(s).toContain('oifname "lo" tcp dport 3001 meta skuid != 0 reject');
  });

  it("no script references plex|pihole|lighttpd|smb|vsftpd|qbittorrent except preflight's read-only baseline", () => {
    const re = /plex|pihole|lighttpd|smb|vsftpd|qbittorrent/i;
    for (const name of SCRIPTS.filter((s) => s !== "preflight.sh")) expect(read(name)).not.toMatch(re);
    for (const f of ["cartoline.service", "env.example"]) expect(read(f)).not.toMatch(re);
    const lines = read("preflight.sh")
      .split("\n")
      .filter((l) => re.test(l) && !/^\s*#/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).toMatch(/^BASELINE_SERVICES=\(|VSFTPD_CONF/);
    // The FTP config is only read.
    for (const l of read("preflight.sh").split("\n").filter((x) => /VSFTPD_CONF/.test(x) && !/^\s*#/.test(x)))
      expect(l).not.toMatch(/>\s*"?\$VSFTPD_CONF|sed\s+-i|\btee\b/);
    expect(read("preflight.sh")).toMatch(/systemctl is-active/);
  });

  it("systemctl only ever changes the cartoline unit", () => {
    for (const name of SCRIPTS) {
      for (const m of codeLines(read(name)).join("\n").matchAll(/systemctl\s+(stop|start|restart|reload|disable|enable|mask|kill)\b([^\n;&|"]*)/g))
        expect(`${name}: ${m[0]}`).toMatch(/systemctl (\w+ cartoline(\.service)?|enable --now cartoline-backup\.timer)\s*$/);
    }
  });

  it("no apt upgrade and no firewall changes outside the opt-in loopback guard", () => {
    for (const name of SCRIPTS.filter((s) => s !== "loopback-guard.sh")) {
      const code = codeLines(read(name)).join("\n");
      expect(code).not.toMatch(/apt(-get)?\s+(-y\s+)?(dist-|full-)?upgrade/);
      expect(code).not.toMatch(/\b(ufw|iptables|nft)\b/);
    }
  });

  it("deploy.sh ships package.json, drizzle and dist side by side and backs up before switching", () => {
    const s = read("deploy.sh");
    for (const part of ["package.json", "package-lock.json", "drizzle", "dist", "legacy", "verify-runtime.sh", "cartoline-admin.sh"]) expect(s).toContain(part);
    expect(s).toContain("npm ci --omit=dev --ignore-scripts");
    // better-sqlite3 ships its binary; a rebuild would need make on the server (#49).
    expect(codeLines(s).join("\n")).not.toContain("npm rebuild");
    expect(s).toContain("--force");
    expect(s).toMatch(/run rm -rf dist\nrun npm run build:all/);
    expect(codeLines(s).join("\n")).not.toMatch(/drizzle-kit|git pull/);
    // The switch step backs up first, then moves current, then restarts.
    // Root runs the root-owned copy installed by setup-server.sh, never the release's own (#66).
    expect(codeLines(s).join("\n")).not.toMatch(/sudo bash \$REL\/deploy\/cartoline-admin/);
    const step = codeLines(s).find((l) => l.includes("sudo /usr/local/sbin/cartoline-admin db-backup"))!;
    expect(step).toBeDefined();
    const backup = step.indexOf("cartoline-admin db-backup");
    const link = step.indexOf("ln -sfn");
    const restart = step.indexOf("systemctl restart cartoline");
    expect(link).toBeGreaterThan(backup);
    expect(restart).toBeGreaterThan(link);
  });

  it("deploy.sh checks the socket on the server in the same ssh -t session as the restart", () => {
    const deploy = codeLines(read("deploy.sh")).join("\n");
    expect(deploy).not.toMatch(/127\.0\.0\.1:3000/);
    // antonio cannot open the socket; sudo in the same terminal reuses the password typed for the restart.
    const steps = codeLines(read("deploy.sh")).filter((l) => l.includes("systemctl restart cartoline") && l.includes("ssh"));
    expect(steps).toHaveLength(2); // deploy and rollback
    for (const s of steps) expect(s).toMatch(/^\s*run ssh -t .*sudo systemctl restart cartoline; \$SERVER_HEALTH/);
    expect(deploy).toMatch(/sudo -u cartoline -- sh -c .*curl -fsS --max-time 5 --unix-socket \$SOCKET http:\/\/localhost\/health/);
  });

  it("deploy.sh --rollback switches and checks health, and refuses a release that still listens on TCP", () => {
    const dry = runStubbed("deploy.sh", ["--rollback", "--url", "https://home-server.example.ts.net"]);
    expect(dry.status).toBe(0);
    const line = dry.stdout.split("\n").find((l) => l.includes("systemctl restart cartoline"))!;
    const remote = line.slice(line.indexOf("antonio@home-server ") + "antonio@home-server ".length);

    const root = mkdtempSync(join(tmpdir(), "cartoline-rb-"));
    try {
      const bin = join(root, "bin");
      mkdirSync(bin);
      const calls = join(root, "calls.log");
      // sudo stub: records the call; runs only the health check. curl stub: healthy unless told otherwise.
      writeFileSync(join(bin, "sudo"), `#!/bin/sh\necho "$*" >> "${calls}"\n[ "$1" = -u ] || exit 0\nshift 3\nexec "$@"\n`);
      writeFileSync(join(bin, "curl"), `#!/bin/sh\necho "curl $*" >> "${calls}"\nexit "\${CURL_EXIT:-0}"\n`);
      writeFileSync(join(bin, "sleep"), "#!/bin/sh\nexit 0\n");
      for (const f of ["sudo", "curl", "sleep"]) chmodSync(join(bin, f), 0o755);
      const release = (name: string, config: string) => {
        mkdirSync(join(root, name, "dist/node/src/server"), { recursive: true });
        writeFileSync(join(root, name, "dist/node/src/server/config.js"), config);
      };
      release("old", "env.PORT");
      release("good", "env.CARTOLINE_WEB_SOCKET");
      release("live", "env.CARTOLINE_WEB_SOCKET");
      const rollback = (previous: string | null, curlExit = "0") => {
        writeFileSync(calls, "");
        for (const [link, to] of [["current", "live"], ["previous", previous]] as const) {
          rmSync(join(root, link), { force: true });
          if (to !== null) symlinkSync(join(root, to), join(root, link));
        }
        const r = spawnSync("sh", ["-c", remote.replaceAll("/opt/cartoline", root)], {
          encoding: "utf8",
          env: { PATH: `${bin}:/usr/bin:/bin`, CURL_EXIT: curlExit },
        });
        return { ...r, current: readlinkSync(join(root, "current")), calls: readFileSync(calls, "utf8") };
      };

      const ok = rollback("good");
      expect(ok.stderr).toBe("");
      expect(ok.status).toBe(0);
      expect(ok.current).toBe(join(root, "good"));
      expect(ok.calls).toMatch(/^systemctl restart cartoline\n-u cartoline -- sh -c /);
      expect(ok.calls).toContain(`curl -fsS --max-time 5 --unix-socket ${SOCKET} http://localhost/health`);

      mkdirSync(join(root, "broken"));
      const broken = rollback("broken");
      expect(broken.status).toBe(1);
      expect(broken.stderr).toMatch(/incompleta/);
      expect(broken.stderr).not.toMatch(/3000/);
      expect(broken.current).toBe(join(root, "live"));
      expect(broken.calls).toBe("");

      for (const previous of [null, "deleted"]) {
        const none = rollback(previous);
        expect(none.status).toBe(1);
        expect(none.stderr).toMatch(/^Errore: nessuna release precedente.*\n$/);
        expect(none.current).toBe(join(root, "live"));
        expect(none.calls).toBe("");
      }

      const refused = rollback("old");
      expect(refused.status).toBe(1);
      expect(refused.stderr).toMatch(/3000/);
      expect(refused.current).toBe(join(root, "live"));
      expect(refused.calls).toBe("");

      const sick = rollback("good", "7");
      expect(sick.status).toBe(1);
      expect(sick.stderr).toMatch(/journalctl -u cartoline/);
      expect(sick.calls.match(/^curl /gm)).toHaveLength(15);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("setup-server.sh installs cartoline-admin root-owned and never chowns or chmods on exFAT", () => {
    const s = read("setup-server.sh");
    expect(s).toMatch(/run install -o root -g root -m 755 "\$SCRIPT_DIR\/cartoline-admin\.sh" "\$ADMIN_BIN"/);
    expect(s).toContain("ADMIN_BIN=/usr/local/sbin/cartoline-admin");
    expect(s).toMatch(/run usermod -aG "\$DATA_GROUP" cartoline/);
    const exfat = /else\n\s*# exFAT[\s\S]*?\n\s*fi\n/.exec(s)?.[0];
    expect(exfat).toBeDefined();
    expect(exfat).toContain("run mkdir -p");
    expect(codeLines(exfat!).join("\n")).not.toMatch(/\b(chown|chmod|install)\b/);
  });

  it("exFAT hardening and checks from the #66 review are in place", () => {
    const d = read("cartoline.service").split("\n").map((l) => l.trim());
    expect(d).toContain("TemporaryFileSystem=/media:ro");
    expect(d).toContain("BindPaths=/media/hdd-data/cartoline");
    expect(d).toContain("NoExecPaths=/media/hdd-data/cartoline");
    const deploy = codeLines(read("deploy.sh")).join("\n");
    // Release modes are fixed on the server (the Mac's openrsync ignores --chmod).
    expect(deploy).toContain("chmod -R go-w,go+rX .");
    expect(deploy).not.toContain("--chmod=");
    // preflight: exFAT is a WARN with the accepted risk, never a FAIL by itself.
    const pre = read("preflight.sh");
    expect(pre).toMatch(/exfat\)\n\s*warn /);
    expect(pre).toMatch(/\*" root:hdd-data"\) warn /);
    // The WAL probe has a random name and is removed on any exit.
    const vr = read("verify-runtime.sh");
    expect(vr).toContain('probe=$(mktemp -p "$DATA" .verify-wal-XXXXXX.db)');
    expect(vr).toMatch(/trap 'rm -f -- "\$probe" "\$probe-wal" "\$probe-shm"' EXIT/);
    // Root runs only the root-owned cartoline-admin.
    const admin = codeLines(read("cartoline-admin.sh")).join("\n");
    expect(admin).toContain('exec sudo "$ADMIN_BIN"');
    expect(admin).not.toMatch(/sudo bash "\$0"/);
  });

  it("the file system check ignores the autofs entry of an automounted HDD", () => {
    const dir = mkdtempSync(join(tmpdir(), "cartoline-findmnt-"));
    try {
      writeFileSync(join(dir, "findmnt"), "#!/bin/sh\nprintf 'autofs\\nexfat\\n'\n");
      chmodSync(join(dir, "findmnt"), 0o755);
      for (const name of ["setup-server.sh", "preflight.sh"]) {
        const line = read(name).split("\n").find((l) => l.startsWith("fstype=$(findmnt"))!;
        expect(line, name).toBeDefined();
        const out = execFileSync("bash", ["-c", `set -euo pipefail; ${line}; printf %s "$fstype"`], {
          env: { PATH: `${dir}:/usr/bin:/bin` },
          encoding: "utf8",
        });
        expect(out, name).toBe("exfat");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("shellcheck clean", (ctx) => {
    const has = spawnSync("shellcheck", ["--version"]);
    if (has.error) return ctx.skip();
    const r = spawnSync("shellcheck", ["-S", "style", ...SCRIPTS.map((s) => join(DEPLOY, s))], { encoding: "utf8" });
    expect(r.stdout + r.stderr).toBe("");
    expect(r.status).toBe(0);
  });
});
