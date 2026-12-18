import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runImport } from "../../scripts/import-dublino/main.js";

// Runs deploy/mac-backup.sh for real on a scratch HOME (with a space and an "&" in its path), with
// stubs for everything that would leave it: ssh, launchctl, osascript, npm, git. The restore check
// is the real one, compiled and installed by `install --apply`.

const DAY = 86_400_000;
const MAC = process.platform === "darwin";
let root: string;
let home: string;
let bin: string;
let tools: string;
let server: string;
let dest: string;
let app: string;
let plist: string;
let good: string;
let log: string;

const T0 = Date.now();
const nightly = (daysAgo: number) => {
  const iso = new Date(T0 - daysAgo * DAY - 60_000).toISOString();
  return `nightly-${iso.slice(0, 19).replaceAll(/[-:]/g, "")}Z.db`;
};
const local = () => readdirSync(dest).sort();
const onServer = (name: string, content: "good" | string = "good") =>
  content === "good" ? copyFileSync(good, join(server, name)) : writeFileSync(join(server, name), content);
const onMac = (...names: string[]) => names.forEach((n) => writeFileSync(join(dest, n), "old copy"));
const reset = (dir: string) => {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
};

function stub(name: string, body: string) {
  writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
}

function run(script: string, args: string[], env: Record<string, string> = {}) {
  writeFileSync(log, "");
  const r = spawnSync("/bin/bash", [script, ...args], {
    encoding: "utf8",
    // Like launchd: no Homebrew and no nvm in PATH.
    env: { PATH: `${bin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, SERVER: server, CALLS: log, STATE: join(root, "state"), ...env },
    timeout: 60_000,
  });
  const calls = readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, calls, notes: calls.filter((c) => c.startsWith("osascript ")), ssh: calls.filter((c) => c.startsWith("ssh ")) };
}
/** What launchd runs: the installed copy, not the repo's. */
const copy = (env?: Record<string, string>) => run(join(app, "deploy/mac-backup.sh"), ["copy", "--apply"], env);
const install = () => run("deploy/mac-backup.sh", ["install", "--apply"], { CARTOLINE_NODE: join(tools, "node") });

let installed: ReturnType<typeof run>;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "cartoline-mac-"));
  home = join(root, "Casa di A & F");
  bin = join(root, "bin");
  tools = join(root, "tools");
  server = join(root, "server");
  log = join(root, "calls.log");
  dest = join(home, "Library/Application Support/Cartoline/backups");
  app = join(home, "Library/Application Support/Cartoline/copia-settimanale");
  plist = join(home, "Library/LaunchAgents/com.cartoline.copia-settimanale.plist");
  good = join(root, "good.db");
  for (const d of [home, bin, tools, server, join(root, "state")]) mkdirSync(d);
  runImport({ dbPath: good, htmlPath: "legacy/dublino_26_antonio_francesca.html" });

  stub("uname", "echo Darwin");
  // Runs the remote command on the scratch "server". SSH_RC: exit code instead of connecting, with
  // SSH_ERR on stderr. HANG: a dead connection. Also records the mode of the file being written.
  stub("ssh", `echo "ssh $*" >> "$CALLS"
if [ -n "$SSH_ERR" ]; then echo "$SSH_ERR" >&2; fi
if [ -n "$SSH_RC" ]; then exit "$SSH_RC"; fi
if [ -n "$HANG" ]; then exec /usr/bin/perl -e 'sleep 8'; fi
for f in "$HOME/Library/Application Support/Cartoline/backups"/.in-arrivo.*/nightly-*; do
  if [ -e "$f" ]; then echo "in-flight $(ls -l "$f" | cut -c1-10)" >> "$CALLS"; fi
done
cmd=\${!#}
if [ -n "$CAT_RC" ] && [[ "$cmd" == *-exec* ]]; then echo half; exit "$CAT_RC"; fi
cd "$SERVER" && exec bash -c "\${cmd//\\/media\\/hdd-data\\/cartoline\\/backups/.}"`);
  // Same wrapper, one second instead of minutes.
  stub("perl", 'if [ -n "$HANG" ]; then exec /usr/bin/perl "$1" "$2" 1 "${@:4}"; fi; exec /usr/bin/perl "$@"');
  // Real commands that log, or fail when FAIL matches "<command> <arguments>".
  for (const c of ["mv", "rm", "sync", "sort", "mkdir", "chmod", "mktemp"])
    stub(c, `echo "${c} $1" >> "$CALLS"; if [[ -n "$FAIL" && "${c} $*" == $FAIL ]]; then exit 1; fi; PATH=/usr/bin:/bin exec ${c} "$@"`);
  // Without arguments it writes the incoming file: a full disk.
  stub("cat", 'if [ $# = 0 ] && [ -n "$NOSPACE" ]; then echo "cat: stdout: No space left on device" >&2; exit 1; fi; exec /bin/cat "$@"');
  stub("osascript", 'echo "osascript ${!#}" >> "$CALLS"');
  stub("sleep", 'echo "sleep $*" >> "$CALLS"');
  stub("ssh-add", 'echo "ssh-add $*" >> "$CALLS"; exit 1');
  stub("git", 'case "$*" in *status*) ;; *rev-parse*) echo 0123456789ab ;; esac');
  // npm is looked up beside node, so that both are the same version.
  symlinkSync(process.execPath, join(tools, "node"));
  stub("../tools/npm", `echo "npm $*" >> "$CALLS"; if [ "$1" = ci ]; then ln -s "${resolve("node_modules")}" node_modules; fi`);
  // REFUSE: how many times bootstrap fails first, as right after a bootout.
  stub("launchctl", `echo "launchctl $*" >> "$CALLS"
case "$1" in
  print) [ -e "$STATE/loaded" ] ;;
  bootout) rm "$STATE/loaded" ;;
  bootstrap) if [ -e "$STATE/refuse" ]; then rm "$STATE/refuse"; exit 5; fi; touch "$STATE/loaded" ;;
esac`);
  if (!MAC) stub("plutil", "exit 0");
  installed = install();
}, 60_000);
afterAll(() => rmSync(root, { recursive: true, force: true }));

beforeEach(() => {
  reset(server);
  reset(dest);
  writeFileSync(join(app, "installed-at"), `${Math.floor(Date.now() / 1000)}\n`);
});

describe("mac-backup.sh install", () => {
  it("installs a frozen copy that does not point back to the repo, and loads the agent", () => {
    expect(installed.stderr).toBe("");
    expect(installed.status).toBe(0);
    expect(installed.ssh).toEqual([]);
    expect(installed.stdout).toMatch(/Tra qualche minuto[^\n]*mac-backup\.sh status/);
    expect(installed.calls.filter((c) => c.startsWith("npm "))).toEqual(["npm ci --omit=dev --ignore-scripts --no-audit --no-fund", "npm rebuild better-sqlite3"]);
    expect(readdirSync(app).sort()).toEqual(["deploy", "dist", "drizzle", "installed-at", "node-path", "node_modules", "package-lock.json", "package.json", "version"]);
    expect(readFileSync(join(app, "node-path"), "utf8")).toMatch(/^\/.*node\n$/);
    expect(installed.calls.some((c) => c.startsWith("launchctl bootstrap gui/"))).toBe(true);
    expect(readFileSync(plist, "utf8")).not.toContain(process.cwd());
    expect(readFileSync(join(app, "deploy/mac-backup.sh"), "utf8")).not.toContain(process.cwd());
  });

  it("the agent runs copy every day and at login, with system paths only", () => {
    const x = readFileSync(plist, "utf8");
    expect(x).toContain("Casa di A &amp; F/Library/Application Support/Cartoline/copia-settimanale/deploy/mac-backup.sh</string>");
    expect(x).toMatch(/<string>copy<\/string>\s*<string>--apply<\/string>/);
    expect(x).toContain("<key>RunAtLoad</key><true/>");
    expect(x).toContain("<string>/usr/bin:/bin:/usr/sbin:/sbin</string>");
    expect(x).toMatch(/StartCalendarInterval<\/key>\s*<dict><key>Hour<\/key><integer>12/);
  });

  it.skipIf(!MAC)("the plist passes plutil -lint", () => {
    expect(spawnSync("plutil", ["-lint", plist], { encoding: "utf8" }).stdout).toContain("OK");
  });

  it("can be repeated: unloads first, retries a refused bootstrap, keeps copies and first date", () => {
    onMac(nightly(2));
    writeFileSync(join(app, "installed-at"), "1000\n");
    writeFileSync(join(root, "state/refuse"), "");
    const r = install();
    expect(r.status).toBe(0);
    const verbs = r.calls.filter((c) => c.startsWith("launchctl")).map((c) => c.split(" ")[1]);
    expect(verbs).toEqual(["print", "bootout", "bootstrap", "bootstrap"]);
    expect(local()).toHaveLength(1);
    expect(readFileSync(join(app, "installed-at"), "utf8")).toBe("1000\n");
  }, 60_000);

  it("remove --apply takes away agent and program, never the copies", () => {
    const keep = join(root, "home-2");
    const d = join(keep, "Library/Application Support/Cartoline/backups");
    mkdirSync(d, { recursive: true });
    mkdirSync(join(keep, "Library/LaunchAgents"), { recursive: true });
    mkdirSync(join(keep, "Library/Application Support/Cartoline/copia-settimanale"));
    const p = join(keep, "Library/LaunchAgents/com.cartoline.copia-settimanale.plist");
    writeFileSync(p, "x");
    writeFileSync(join(d, nightly(1)), "copy");
    const state = join(root, "state-2");
    mkdirSync(state);
    writeFileSync(join(state, "loaded"), "");
    const dry = run("deploy/mac-backup.sh", ["remove"], { HOME: keep, STATE: state });
    expect(dry.calls).toEqual([]);
    expect(existsSync(p)).toBe(true);
    const r = run("deploy/mac-backup.sh", ["remove", "--apply"], { HOME: keep, STATE: state });
    expect(r.status).toBe(0);
    expect(existsSync(p)).toBe(false);
    expect(existsSync(join(state, "loaded"))).toBe(false);
    expect(readdirSync(join(keep, "Library/Application Support/Cartoline"))).toEqual(["backups"]);
    expect(readdirSync(d)).toHaveLength(1);
  });

  it("status shows agent and copies, and never connects", () => {
    onMac(nightly(3), nightly(10));
    const r = run("deploy/mac-backup.sh", ["status"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/Agente: attivo[\s\S]*Copie: 2 in [\s\S]*\(3 giorni\)/);
    expect(r.ssh).toEqual([]);
  });
});

describe("mac-backup.sh copy", () => {
  it("takes the newest nightly, checks it and keeps it private", () => {
    onServer(nightly(1));
    onServer(nightly(2), "older");
    const r = copy();
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Backup ripristinabile");
    expect(local()).toEqual([nightly(1)]);
    expect(readFileSync(join(dest, local()[0]!)).equals(readFileSync(good))).toBe(true);
    expect(statSync(join(dest, local()[0]!)).mode & 0o777).toBe(0o600);
    expect(statSync(dest).mode & 0o777).toBe(0o700);
    expect(r.notes).toEqual([]);
    for (const c of r.ssh) {
      expect(c).toContain("-o BatchMode=yes -o ConnectTimeout=15");
      expect(c).toContain("antonio@home-server");
      expect(c).not.toMatch(/StrictHostKeyChecking|KnownHosts/i);
    }
  });

  it("does not connect while the newest copy is younger than 7 days, and does at 7", () => {
    onServer(nightly(0));
    onMac(nightly(6));
    const young = copy();
    expect(young.status).toBe(0);
    expect(young.ssh).toEqual([]);
    reset(dest);
    onMac(nightly(7));
    expect(copy().status).toBe(0);
    expect(local()).toEqual([nightly(7), nightly(0)].sort());
  });

  it("ignores hostile names on the server", () => {
    const real = nightly(1);
    onServer(real);
    for (const n of [
      "nightly-99991231T235959Z.db", // would always win
      "nightly-20261399T000000Z.db",
      `${real};touch pwned.db`,
      "nightly-$(touch pwned).db",
      `nightly-x\n${real}`,
      `${real}\n`,
      "nightly-zzz.db",
    ])
      onServer(n, "evil");
    symlinkSync(good, join(server, nightly(0)));
    const r = copy();
    expect(r.status).toBe(0);
    expect(local()).toEqual([real]);
    expect(readdirSync(server)).not.toContain("pwned");
    expect(r.ssh.at(-1)).toContain(`find /media/hdd-data/cartoline/backups/${real} -maxdepth 0 -type f `);
  });

  it("rejects a corrupt copy, keeps every older one and notifies", () => {
    const old = Array.from({ length: 13 }, (_, i) => nightly(8 + i * 7));
    onMac(...old);
    onServer(nightly(1), "not a database, really not one");
    const r = copy();
    expect(r.status).toBe(1);
    expect(r.notes.join()).toContain("non supera la prova di ripristino");
    expect(local()).toEqual(old.sort()); // not even the rotation ran, and no temporary file stays
  });

  it("after a good copy keeps the newest 12 and nothing else is deleted", () => {
    const old = Array.from({ length: 13 }, (_, i) => nightly(8 + i * 7));
    onMac(...old, "mia-copia.db", "nightly-vecchio.db");
    onServer(nightly(0));
    expect(copy().status).toBe(0);
    expect(local()).toEqual([nightly(0), ...old.slice(0, 11), "mia-copia.db", "nightly-vecchio.db"].sort());
  });

  it.each(["255", "142"])("an unreachable server (%s) is quiet up to 14 days, then notifies", (SSH_RC) => {
    onMac(nightly(14));
    const quiet = copy({ SSH_RC });
    expect(quiet.status).toBe(0);
    expect(quiet.stdout).toContain("non raggiungibile");
    expect(quiet.notes).toEqual([]);
    expect(quiet.calls.filter((c) => c === "sleep 60")).toHaveLength(2); // three tries: the network after a wake-up
    reset(dest);
    onMac(nightly(15));
    const loud = copy({ SSH_RC });
    expect(loud.status).toBe(1);
    expect(loud.notes.join()).toMatch(/non raggiungibile.*15 giorni/);
    expect(local()).toEqual([nightly(15)]);
  });

  it("with no copy yet, the 14 days start at the installation", () => {
    expect(copy({ SSH_RC: "255" }).status).toBe(0);
    writeFileSync(join(app, "installed-at"), `${Math.floor((Date.now() - 15 * DAY) / 1000)}\n`);
    expect(copy({ SSH_RC: "255" }).notes).toHaveLength(1);
  });

  it("a connection lost halfway counts as unreachable and leaves nothing", () => {
    onMac(nightly(8));
    onServer(nightly(1));
    const r = copy({ CAT_RC: "255" });
    expect(r.status).toBe(0);
    expect(local()).toEqual([nightly(8)]);
    expect(copy({ CAT_RC: "1" }).status).toBe(1);
    expect(local()).toEqual([nightly(8)]);
  });

  it("says when the nightly backup on the server has stopped, but keeps the copy", () => {
    onServer(nightly(4));
    const r = copy();
    expect(r.status).toBe(1);
    expect(r.notes.join()).toMatch(/sembra fermo.*4 giorni/);
    expect(local()).toEqual([nightly(4)]);
    // Nothing newer on the server than what the Mac has.
    reset(dest);
    onMac(nightly(9));
    reset(server);
    onServer(nightly(9));
    const same = copy();
    expect(same.notes.join()).toMatch(/sembra fermo.*9 giorni/);
    expect(readFileSync(join(dest, nightly(9)), "utf8")).toBe("old copy");
  });

  it("notifies when the server has no valid nightly or the directory cannot be read", () => {
    expect(copy().notes.join()).toContain("nessun backup notturno valido");
    expect(copy({ SSH_RC: "1" }).notes.join()).toContain("non si legge");
  });

  it.each([
    ["mkdir *"],
    ["chmod 700 *"],
    ["mktemp *"],
    ["sort *"], // inside a command substitution
    ["mv *"],
    ["sync*"],
    ["rm -f *"], // inside the rotation pipeline
  ])("any other failing command (%s) notifies once and loses no copy", (FAIL) => {
    const old = Array.from({ length: 12 }, (_, i) => nightly(8 + i * 7));
    onMac(...old);
    onServer(nightly(1));
    const r = copy({ FAIL });
    expect(r.status).toBe(1);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toContain("si è interrotta per un errore");
    expect(local()).toEqual(expect.arrayContaining(old));
    expect(local().filter((n) => n.startsWith("."))).toEqual([]);
  });

  it("notifies once when the destination cannot be used", () => {
    rmSync(dest, { recursive: true });
    writeFileSync(dest, "a file, not a directory");
    const r = copy();
    rmSync(dest);
    expect(r.status).toBe(1);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toContain("si è interrotta per un errore");
  });

  it("a script error that bash 3.2 reports as success still notifies and exits 1", () => {
    // `set -u` with an EXIT trap: bash 3.2 gives the trap status 0.
    const broken = join(app, "deploy/broken.sh");
    writeFileSync(broken, readFileSync(join(app, "deploy/mac-backup.sh"), "utf8").replace("  umask 077\n", '  umask 077\n  echo "$not_set"\n'));
    const r = run(broken, ["copy", "--apply"]);
    rmSync(broken);
    expect(r.status).not.toBe(0);
    expect(r.notes).toHaveLength(1);
  });

  it.each([
    ["antonio@home-server: Permission denied (publickey).", "rifiuta la chiave ssh"],
    ["Host key verification failed.", "chiave di home-server"],
  ])("a refused connection notifies at once, without waiting 14 days (%s)", (SSH_ERR, text) => {
    onMac(nightly(8));
    const r = copy({ SSH_RC: "255", SSH_ERR });
    expect(r.status).toBe(1);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toContain(text);
    expect(r.stderr).toContain(SSH_ERR); // still in the log
    expect(r.calls).not.toContain("sleep 60");
  });

  it("a Mac without space notifies at once, whoever reports it", () => {
    onMac(nightly(8));
    onServer(nightly(1));
    for (const env of [{ NOSPACE: "1" }, { SSH_RC: "255", SSH_ERR: "write: No space left on device" }] as Record<string, string>[]) {
      const r = copy(env);
      expect(r.status).toBe(1);
      expect(r.notes).toHaveLength(1);
      expect(r.notes[0]).toContain("spazio sul Mac");
      expect(local()).toEqual([nightly(8)]);
    }
  });

  it("an ordinary ssh error stays quiet but goes to the log", () => {
    const r = copy({ SSH_RC: "255", SSH_ERR: "ssh: connect to host home-server port 22: Operation timed out" });
    expect(r.status).toBe(0);
    expect(r.notes).toEqual([]);
    expect(r.stderr).toContain("Operation timed out");
  });

  it("gives up on a connection that hangs", () => {
    onServer(nightly(1));
    const r = copy({ HANG: "1" });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("non raggiungibile");
    expect(r.notes).toEqual([]);
  });

  it("the file is private while it arrives too", () => {
    onServer(nightly(1));
    expect(copy().calls.filter((c) => c.startsWith("in-flight"))).toEqual(["in-flight -rw-------"]);
  });

  it("flushes to disk before the final name and before the rotation", () => {
    onMac(...Array.from({ length: 12 }, (_, i) => nightly(8 + i * 7)));
    onServer(nightly(1));
    const order = copy().calls.map((c) => c.trim()).filter((c) => /^(mv|sync|rm -f)/.test(c)).map((c) => c.split(" ")[0]);
    expect(order).toEqual(["sync", "mv", "sync", "rm"]);
  });

  it("a newest file of 200 MB or more is not downloaded, and notifies", () => {
    onMac(nightly(8));
    onServer(nightly(2));
    onServer(nightly(1), "x");
    truncateSync(join(server, nightly(1)), 200 * 1024 * 1024);
    const r = copy();
    expect(r.status).toBe(1);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatch(/vuoto o supera 200 MB/);
    expect(local()).toEqual([nightly(8)]);
  });

  it("a broken Node is not mistaken for a broken backup", () => {
    onServer(nightly(1));
    const p = join(app, "node-path");
    const node = readFileSync(p, "utf8");
    writeFileSync(p, "/nonexistent/node\n");
    const r = copy();
    writeFileSync(p, node);
    expect(r.status).toBe(1);
    expect(r.notes.join()).toContain("il controllo dei backup non parte");
    expect(r.ssh).toEqual([]);
  });

  it("removes the leftovers of a killed run only when a day old", () => {
    onMac(nightly(1));
    for (const d of [".in-arrivo.old111", ".in-arrivo.new111"]) mkdirSync(join(dest, d));
    const old = new Date(Date.now() - 2 * DAY);
    utimesSync(join(dest, ".in-arrivo.old111"), old, old);
    expect(copy().status).toBe(0);
    expect(local()).toEqual([".in-arrivo.new111", nightly(1)].sort());
  });

  it("without --apply only prints the plan", () => {
    const r = run("deploy/mac-backup.sh", ["copy"]);
    expect(r.status).toBe(0);
    expect(r.calls).toEqual([]);
    expect(r.stdout).toMatch(/\[dry-run\] ssh antonio@home-server/);
    expect(local()).toEqual([]);
  });
});
