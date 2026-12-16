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
// Not a logged stub: makes install-node.sh take the "Node missing" path on any machine.
writeFileSync(join(stubDir, "node"), "#!/bin/sh\necho 20\n");
chmodSync(join(stubDir, "node"), 0o755);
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

describe("tailscale.sh up --apply checks the live configuration", () => {
  const dir = mkdtempSync(join(tmpdir(), "viaggi-ts-"));
  const fixture = join(dir, "serve.json");
  const log = join(dir, "calls.log");
  writeFileSync(
    join(dir, "tailscale"),
    `#!/bin/sh\nif [ "$*" = "serve status --json" ]; then cat "${fixture}"; else echo "tailscale $*" >> "${log}"; fi\n`,
  );
  chmodSync(join(dir, "tailscale"), 0o755);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const web = (port: string, target: string) => ({ [`h.ts.net:${port}`]: { Handlers: { "/": { Proxy: target } } } });
  const ours = { ...web("8443", "http://127.0.0.1:3000"), ...web("443", "http://127.0.0.1:3001") };
  function up(cfg: object) {
    writeFileSync(fixture, JSON.stringify(cfg));
    writeFileSync(log, "");
    const res = spawnSync("bash", [join(DEPLOY, "tailscale.sh"), "--apply", "up"], {
      env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir },
      encoding: "utf8",
      timeout: 10_000,
    });
    return { status: res.status, calls: readFileSync(log, "utf8"), output: res.stdout + res.stderr };
  }

  it("refuses before changing anything when 8443 is already public", () => {
    const res = up({ Web: web("8443", "http://127.0.0.1:3000"), AllowFunnel: { "h.ts.net:8443": true } });
    expect(res.status).toBe(1);
    expect(res.calls).toBe("");
    expect(res.output).toMatch(/8443 è aperta su internet/);
  });

  it("refuses when 443 points at the web app", () => {
    const res = up({ Web: web("443", "http://127.0.0.1:3000"), AllowFunnel: { "h.ts.net:443": true } });
    expect(res.status).toBe(1);
    expect(res.calls).toBe("");
  });

  it("passes and reports success with only our two targets", () => {
    const res = up({ TCP: { "443": {}, "8443": {} }, Web: ours, AllowFunnel: { "h.ts.net:443": true } });
    expect(res.status, res.output).toBe(0);
    expect(res.calls).toMatch(/serve --bg --https=8443/);
    expect(res.output).toMatch(/Configurazione verificata/);
  });

  it("fails after up when the result is not what was asked", () => {
    const res = up({});
    expect(res.status).toBe(1);
    expect(res.output).toMatch(/manca 443/);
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
    expect(unit).toMatch(/^ReadWritePaths=\/media\/hdd-data\/viaggi$/m);
    expect(unit).toMatch(/^RequiresMountsFor=\/media\/hdd-data\/viaggi$/m);
    expect(unit).toMatch(/^SupplementaryGroups=hdd-data$/m);
    expect(unit).toMatch(/^ProtectSystem=strict$/m);
    expect(unit).not.toMatch(/DEV_USER/);
    expect(unit).not.toMatch(/^Environment=/m);
  });

  it("env.example has NODE_ENV=production, the DB on the HDD and no DEV_USER", () => {
    const env = read("env.example");
    expect(env).toMatch(/^NODE_ENV=production$/m);
    expect(env).toMatch(/^VIAGGI_DB=\/media\/hdd-data\/viaggi\/viaggi\.db$/m);
    expect(env).toMatch(/^PORT=3000$/m);
    expect(env).toMatch(/^MCP_PORT=3001$/m);
    expect(env).toMatch(/^VIAGGI_OAUTH_REDIRECTS=https:\/\/claude\.ai\/api\/mcp\/auth_callback$/m);
    expect(env).not.toMatch(/DEV_USER/);
  });

  it("on the exFAT HDD the scripts never chown or chmod: access comes from the mount options", () => {
    for (const file of shellScripts()) {
      for (const line of codeLines(read(file))) {
        if (/hdd-data|DATA_DIR|BACKUP_DIR/.test(line))
          expect(line, `${file}: ${line}`).not.toMatch(/\b(chown|chmod|install\s+-d)\b/);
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
