import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Static checks on the nightly backup units (#28) and on how setup-server.sh installs them.
const read = (name: string) => readFileSync(`deploy/${name}`, "utf8");
const directives = (name: string) => read(name).split("\n").map((l) => l.trim()).filter((l) => /^\w+=/.test(l));

describe("cartoline-backup.service", () => {
  it("runs the compiled nightly script once, as cartoline, with the env file of the app", () => {
    const d = directives("cartoline-backup.service");
    for (const x of [
      "Type=oneshot",
      "User=cartoline",
      "Group=cartoline",
      "EnvironmentFile=/etc/cartoline/env",
      "WorkingDirectory=/opt/cartoline/current",
      "ExecStart=/usr/bin/env NODE_ENV=production /usr/bin/node dist/node/scripts/db-nightly.js",
    ])
      expect(d).toContain(x);
    expect(existsSync("scripts/db-nightly.ts")).toBe(true);
    // A failure must stay visible: no ignored exit codes.
    expect(read("cartoline-backup.service")).not.toMatch(/^ExecStart=-|^SuccessExitStatus=/m);
  });

  it("keeps every sandbox setting of cartoline.service, with no network instead of loopback", () => {
    const sandbox =
      /^(NoNewPrivileges|Protect\w+|Private\w+|ReadWritePaths|TemporaryFileSystem|BindPaths|NoExecPaths|Restrict(Namespaces|Realtime|SUIDSGID)|LockPersonality|CapabilityBoundingSet|SystemCall\w+|SupplementaryGroups|RequiresMountsFor|UMask)=/;
    const main = directives("cartoline.service").filter((l) => sandbox.test(l));
    expect(main.length).toBeGreaterThan(20);
    expect(directives("cartoline-backup.service")).toEqual(expect.arrayContaining(main));
    expect(directives("cartoline-backup.service")).toEqual(expect.arrayContaining(["PrivateNetwork=yes", "RestrictAddressFamilies=AF_UNIX"]));
  });

  it("gives way to everything else on the box", () => {
    expect(directives("cartoline-backup.service")).toEqual(
      expect.arrayContaining(["Nice=19", "CPUWeight=10", "IOWeight=10", "IOSchedulingClass=best-effort", "IOSchedulingPriority=7"]),
    );
  });
});

describe("cartoline-backup.timer", () => {
  it("runs once a night with a small random delay and catches up after downtime", () => {
    const d = directives("cartoline-backup.timer");
    expect(d.filter((l) => l.startsWith("On"))).toEqual(["OnCalendar=*-*-* 05:15:00"]);
    expect(d).toContain("RandomizedDelaySec=15min");
    expect(d).toContain("Persistent=true");
    expect(d).toContain("WantedBy=timers.target");
  });
});

describe("setup-server.sh", () => {
  it("plans both units, then the reload, then enabling the timer, all as a dry run", () => {
    const r = spawnSync("bash", ["deploy/setup-server.sh"], { encoding: "utf8", timeout: 20_000 });
    expect(r.status).toBe(0);
    const at = (s: string) => {
      const i = r.stdout.indexOf(s);
      expect(i, s).toBeGreaterThan(-1);
      return i;
    };
    const service = at("/etc/systemd/system/cartoline-backup.service\n");
    const timer = at("/etc/systemd/system/cartoline-backup.timer\n");
    const reload = at("[dry-run] systemctl daemon-reload");
    expect(Math.max(service, timer)).toBeLessThan(reload);
    expect(at("[dry-run] systemctl enable --now cartoline-backup.timer")).toBeGreaterThan(reload);
  });

  it("the backup units name no other service", () => {
    for (const f of ["cartoline-backup.service", "cartoline-backup.timer"])
      expect(read(f)).not.toMatch(/plex|pihole|lighttpd|smb|vsftpd|qbittorrent/i);
  });
});
