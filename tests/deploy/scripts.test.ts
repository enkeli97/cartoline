import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const DEPLOY = join(import.meta.dirname, "..", "..", "deploy");
const read = (name: string) => readFileSync(join(DEPLOY, name), "utf8");
const deployFiles = () => readdirSync(DEPLOY).filter((f) => !f.startsWith("."));
const shellScripts = () => deployFiles().filter((f) => f.endsWith(".sh"));

/** Scripts that change something on a machine; each must do nothing without --apply. */
const MUTATING = ["install-node.sh", "setup-server.sh", "tailscale.sh", "deploy.sh"];
/** Commands that change state; stubbed so a test can see whether a script called them. */
const STUBBED = ["sudo", "systemctl", "tailscale", "useradd", "apt-get", "ssh", "rsync", "runuser", "curl", "npm"];

const stubDir = mkdtempSync(join(tmpdir(), "viaggi-deploy-stubs-"));
const callLog = join(stubDir, "calls.log");
for (const name of STUBBED) {
  const stub = join(stubDir, name);
  writeFileSync(stub, `#!/bin/sh\necho "${name} $*" >> "${callLog}"\n`);
  chmodSync(stub, 0o755);
}
afterAll(() => rmSync(stubDir, { recursive: true, force: true }));

function runWithStubs(script: string, args: string[]): { calls: string; status: number | null; output: string } {
  writeFileSync(callLog, "");
  const res = spawnSync("bash", [join(DEPLOY, script), ...args], {
    env: { PATH: `${stubDir}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: stubDir },
    encoding: "utf8",
    timeout: 10_000,
  });
  return { calls: readFileSync(callLog, "utf8"), status: res.status, output: res.stdout + res.stderr };
}

/** Non-comment lines; a comment is any text after an unquoted-looking leading `#` or `//`. */
const codeLines = (text: string) =>
  text.split("\n").filter((l) => !/^\s*(#|\/\/)/.test(l));

describe("deploy/ Tailscale exposure", () => {
  it("no funnel line mentions 3000 or 8443", () => {
    for (const file of deployFiles()) {
      for (const line of read(file).split("\n")) {
        if (/funnel/i.test(line)) expect(line, `${file}: ${line}`).not.toMatch(/3000|8443/);
      }
    }
  });

  it("exactly one funnel up command, to 127.0.0.1:3001 on 443", () => {
    const ups = deployFiles()
      .flatMap((f) => codeLines(read(f)))
      .filter((l) => /tailscale\s+funnel\b/.test(l) && !/\b(status|off)\b/.test(l));
    expect(ups).toHaveLength(1);
    expect(ups[0]).toMatch(/--bg\s+--https=443\s+http:\/\/127\.0\.0\.1:3001\b/);
  });

  it("port 3000 is published only by the serve line on 8443", () => {
    const lines = codeLines(read("tailscale.sh")).filter((l) => /tailscale\s+serve\b/.test(l) && /3000/.test(l));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/--bg\s+--https=8443\s+http:\/\/127\.0\.0\.1:3000\b/);
  });

  it("every tailscale serve/funnel command in deploy/ is one of the allowed ones", () => {
    const allowed = [
      /^\s*run tailscale serve --bg --https=8443 http:\/\/127\.0\.0\.1:3000$/,
      /^\s*run tailscale funnel --bg --https=443 http:\/\/127\.0\.0\.1:3001$/,
      /^\s*run tailscale funnel --https=443 off$/,
      /^\s*run tailscale serve --https=8443 off$/,
      /^\s*tailscale (serve|funnel) status$/,
      /^\s*tailscale serve status --json \| python3 -c '$/,
    ];
    for (const file of deployFiles()) {
      for (const line of codeLines(read(file))) {
        expect(line, `${file}: ${line}`).not.toMatch(/set-raw/);
        if (!/\btailscale\s+(serve|funnel|"\$|\$)/.test(line)) continue;
        if (file === "preflight.sh" && /tailscale "\$kind" status/.test(line)) continue;
        expect(allowed.some((re) => re.test(line)), `${file}: ${line}`).toBe(true);
      }
    }
  });
});

describe("deploy/ systemd unit and env", () => {
  it("unit runs as viaggi with NODE_ENV from env file, UMask 0077, no DEV_USER", () => {
    const unit = read("viaggi.service");
    expect(unit).toMatch(/^User=viaggi$/m);
    expect(unit).toMatch(/^Group=viaggi$/m);
    expect(unit).toMatch(/^EnvironmentFile=\/etc\/viaggi\/env$/m);
    expect(unit).toMatch(/^UMask=0077$/m);
    expect(unit).toMatch(/^MemoryMax=512M$/m);
    expect(unit).toMatch(/^CPUWeight=50$/m);
    expect(unit).toMatch(/^ReadWritePaths=\/var\/lib\/viaggi$/m);
    expect(unit).toMatch(/^ProtectSystem=strict$/m);
    expect(unit).not.toMatch(/DEV_USER/);
    expect(unit).not.toMatch(/^Environment=/m);
    expect(unit).not.toMatch(/hdd-data/);
  });

  it("env.example has NODE_ENV=production, the DB in /var/lib/viaggi and no DEV_USER", () => {
    const env = read("env.example");
    expect(env).toMatch(/^NODE_ENV=production$/m);
    expect(env).toMatch(/^VIAGGI_DB=\/var\/lib\/viaggi\/viaggi\.db$/m);
    expect(env).toMatch(/^PORT=3000$/m);
    expect(env).toMatch(/^MCP_PORT=3001$/m);
    expect(env).toMatch(/^VIAGGI_OAUTH_REDIRECTS=https:\/\/claude\.ai\/api\/mcp\/auth_callback$/m);
    expect(env).not.toMatch(/DEV_USER/);
  });

  it("no script writes to the shared HDD", () => {
    for (const file of shellScripts()) {
      for (const line of codeLines(read(file))) {
        expect(line, `${file}: ${line}`).not.toMatch(/\/media\/hdd-data/);
      }
    }
  });
});

describe("deploy/ scripts are safe by default", () => {
  for (const script of MUTATING) {
    it(`${script} calls nothing without --apply`, () => {
      const help = runWithStubs(script, ["--help"]);
      expect(help.status).toBe(0);
      expect(help.calls).toBe("");
      const noArgs = runWithStubs(script, script === "setup-server.sh" ? ["--public-url", "https://home-server.example.ts.net"] : script === "tailscale.sh" ? ["up"] : []);
      expect(noArgs.calls, noArgs.output).toBe("");
      expect(noArgs.output).toMatch(/\[dry-run\]/);
    });
  }

  it("viaggi-admin.sh without a command only prints usage", () => {
    const res = runWithStubs("viaggi-admin.sh", []);
    expect(res.calls).toBe("");
    expect(res.status).not.toBe(0);
    expect(res.output).toMatch(/Uso:/);
  });

  it("no script references the other services, except preflight's read-only baseline", () => {
    for (const file of deployFiles().filter((f) => f !== "preflight.sh")) {
      expect(read(file), file).not.toMatch(/plex|pihole|lighttpd|smb|samba|vsftpd|qbittorrent/i);
    }
    for (const line of read("preflight.sh").split("\n")) {
      if (/plex|pihole|lighttpd|smb|vsftpd|qbittorrent/i.test(line) && !/^\s*#/.test(line))
        expect(line, line).not.toMatch(/systemctl\s+(stop|start|restart|disable|enable|kill|mask)/);
    }
  });

  it("systemctl only ever changes the viaggi unit", () => {
    for (const file of shellScripts()) {
      for (const line of codeLines(read(file))) {
        const m = line.match(/systemctl\s+(stop|start|restart|disable|enable|kill|mask|reload)\s+([\w.@-]+)/);
        if (m) expect(m[2], `${file}: ${line}`).toMatch(/^viaggi(\.service)?$/);
      }
    }
  });

  it("shellcheck is clean", (ctx) => {
    const found = spawnSync("shellcheck", ["--version"]);
    if (found.error) return ctx.skip();
    const files = shellScripts().map((f) => join(DEPLOY, f));
    expect(() => execFileSync("shellcheck", ["-x", "-P", DEPLOY, ...files], { encoding: "utf8" })).not.toThrow();
  });
});
