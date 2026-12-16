import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

// Static checks on deploy/: the scripts are run by Antonio on the server, never by tests,
// so these tests read them, lint them, and run them only in dry-run mode against stubs.

const DEPLOY = "deploy";
const read = (name: string) => readFileSync(join(DEPLOY, name), "utf8");
const SCRIPTS = ["preflight.sh", "install-node.sh", "setup-server.sh", "tailscale.sh", "deploy.sh", "verify-runtime.sh", "viaggi-admin.sh"];
const MUTATING = ["install-node.sh", "setup-server.sh", "tailscale.sh", "deploy.sh", "viaggi-admin.sh"];
const STUBS = ["sudo", "systemctl", "tailscale", "useradd", "apt-get", "ssh", "rsync", "npm", "curl", "install", "ln", "chown", "chmod"];

/** Every text file git knows about (tracked or new and not ignored). */
function repoFiles(): string[] {
  return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => f && existsSync(f) && !/\.(png|jpg|jpeg|webp|ico|woff2?|db)$/.test(f));
}

/** Arguments of every `tailscale funnel …` invocation in a text (up to a backtick, newline or shell separator). */
function funnelInvocations(text: string): string[] {
  return [...text.matchAll(/tailscale\s+funnel\b([^`\n;&|)"]*)/g)].map((m) => m[1]!.trim());
}

/** Non-comment lines of a shell script. */
function codeLines(script: string): string[] {
  return script.split("\n").filter((l) => !/^\s*#/.test(l));
}

describe("tailscale publishing", () => {
  it("no funnel line mentions 3000 or 8443", () => {
    const offenders: string[] = [];
    for (const file of repoFiles()) {
      for (const args of funnelInvocations(readFileSync(file, "utf8")))
        if (/3000|8443/.test(args)) offenders.push(`${file}: tailscale funnel ${args}`);
    }
    expect(offenders).toEqual([]);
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

  it("port 3000 is served only by the serve --https=8443 line", () => {
    const lines = codeLines(read("tailscale.sh")).filter((l) => /tailscale\s+serve\b/.test(l) && /3000/.test(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/tailscale serve --bg --https=8443 http:\/\/127\.0\.0\.1:3000\s*$/);
  });
});

describe("systemd unit and env file", () => {
  const unit = () => read("viaggi.service");
  const directives = () =>
    unit()
      .split("\n")
      .filter((l) => /^\w+=/.test(l))
      .map((l) => l.trim());

  it("unit runs as viaggi with NODE_ENV from env file, UMask 0077, no DEV_USER", () => {
    const d = directives();
    expect(d).toContain("User=viaggi");
    expect(d).toContain("Group=viaggi");
    expect(d).toContain("EnvironmentFile=/etc/viaggi/env");
    // Pinned in the unit too: an unset NODE_ENV means development in loadConfig.
    expect(d).toContain("Environment=NODE_ENV=production");
    expect(d).toContain("UMask=0077");
    expect(d).toContain("WorkingDirectory=/opt/viaggi/current");
    expect(d).toContain("NoNewPrivileges=yes");
    expect(d).toContain("ProtectSystem=strict");
    expect(d).toContain("ReadWritePaths=/media/hdd-data/viaggi");
    expect(d).toContain("RequiresMountsFor=/media/hdd-data/viaggi");
    expect(d).toContain("Restart=on-failure");
    expect(unit()).not.toMatch(/DEV_USER/);
    expect(unit()).not.toMatch(/0\.0\.0\.0/);
  });

  it("ExecStart runs the same entry point as npm start", () => {
    const start = (JSON.parse(readFileSync("package.json", "utf8")) as { scripts: { start: string } }).scripts.start;
    expect(start).toBe("node dist/node/src/server/main.js");
    expect(directives()).toContain("ExecStart=/usr/bin/node dist/node/src/server/main.js");
  });

  it("env.example has NODE_ENV=production and no DEV_USER", () => {
    const env = read("env.example");
    const vars = env.split("\n").filter((l) => /^[A-Z_]+=/.test(l));
    expect(vars).toContain("NODE_ENV=production");
    expect(vars).toContain("VIAGGI_DB=/media/hdd-data/viaggi/viaggi.db");
    expect(vars).toContain("PORT=3000");
    expect(vars).toContain("MCP_PORT=3001");
    expect(vars).toContain("VIAGGI_OAUTH_REDIRECTS=https://claude.ai/api/mcp/auth_callback");
    expect(vars.some((v) => /^VIAGGI_PUBLIC_URL=https:\/\/home-server\./.test(v))).toBe(true);
    expect(codeLines(env).join("\n")).not.toMatch(/DEV_USER/);
  });
});

describe("scripts", () => {
  let stubDir: string;
  let log: string;

  beforeAll(() => {
    stubDir = mkdtempSync(join(tmpdir(), "viaggi-stubs-"));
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

  it.each(["install-node.sh", "setup-server.sh", "tailscale.sh", "deploy.sh"])("%s dry run prints its plan", (name) => {
    const r = runStubbed(name, []);
    expect(r.stderr).toBe(r.stderr); // keep stderr visible on failure
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/\[dry-run\]/);
  });

  it("no script references plex|pihole|lighttpd|smb|vsftpd|qbittorrent except preflight's read-only is-active list", () => {
    const re = /plex|pihole|lighttpd|smb|vsftpd|qbittorrent/i;
    for (const name of SCRIPTS.filter((s) => s !== "preflight.sh")) expect(read(name)).not.toMatch(re);
    for (const f of ["viaggi.service", "env.example"]) expect(read(f)).not.toMatch(re);
    const lines = read("preflight.sh")
      .split("\n")
      .filter((l) => re.test(l) && !/^\s*#/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) expect(l).toMatch(/^BASELINE_SERVICES=\(/);
    expect(read("preflight.sh")).toMatch(/systemctl is-active/);
  });

  it("systemctl only ever changes the viaggi unit", () => {
    for (const name of SCRIPTS) {
      for (const m of codeLines(read(name)).join("\n").matchAll(/systemctl\s+(stop|start|restart|reload|disable|enable|mask|kill)\b([^\n;&|"]*)/g))
        expect(`${name}: ${m[0]}`).toMatch(/systemctl \w+ viaggi(\.service)?\s*$/);
    }
  });

  it("no apt upgrade and no firewall changes", () => {
    for (const name of SCRIPTS) {
      const code = codeLines(read(name)).join("\n");
      expect(code).not.toMatch(/apt(-get)?\s+(-y\s+)?(dist-|full-)?upgrade/);
      expect(code).not.toMatch(/\b(ufw|iptables|nft)\b/);
    }
  });

  it("deploy.sh ships package.json, drizzle and dist side by side and backs up before switching", () => {
    const s = read("deploy.sh");
    for (const part of ["package.json", "package-lock.json", "drizzle", "dist", "legacy", "verify-runtime.sh", "viaggi-admin.sh"]) expect(s).toContain(part);
    expect(s).toContain("npm ci --omit=dev");
    expect(codeLines(s).join("\n")).not.toMatch(/drizzle-kit|git pull/);
    // The switch step backs up first, then moves current, then restarts.
    const step = codeLines(s).find((l) => l.includes("viaggi-admin.sh db-backup"))!;
    expect(step).toBeDefined();
    const backup = step.indexOf("viaggi-admin.sh db-backup");
    const link = step.indexOf("ln -sfn");
    const restart = step.indexOf("systemctl restart viaggi");
    expect(link).toBeGreaterThan(backup);
    expect(restart).toBeGreaterThan(link);
  });

  it("shellcheck clean", (ctx) => {
    const has = spawnSync("shellcheck", ["--version"]);
    if (has.error) return ctx.skip();
    const r = spawnSync("shellcheck", ["-S", "style", ...SCRIPTS.map((s) => join(DEPLOY, s))], { encoding: "utf8" });
    expect(r.stdout + r.stderr).toBe("");
    expect(r.status).toBe(0);
  });
});
