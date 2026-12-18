import { spawnSync } from "node:child_process";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runImport } from "../../scripts/import-dublino/main.js";

// Runs the restore block exactly as written in docs/backup-restore.md, on a scratch directory,
// with stubs for systemctl and runuser and one command at a time made to fail.

const block = /```bash\nsudo (bash -euo pipefail -c '\n[^']*\n')\n```/.exec(readFileSync("docs/backup-restore.md", "utf8"))?.[1] ?? "";
const CHECK = "/usr/bin/node /opt/cartoline/current/dist/node/scripts/db-check-backup.js";
const REAL_CHECK = `"${process.execPath}" --import "${import.meta.resolve("tsx")}" "${resolve("scripts/db-check-backup.ts")}"`;
const APP = "cartoline";
const TIMER = "cartoline-backup.timer";
const FILES = ["cartoline.db", "cartoline.db-shm", "cartoline.db-wal"];
const B = "nightly-20261218T042007Z.db";

let bin: string;
let root: string;
let data: string;
let units: string;

// FAIL is a bash pattern matched against "<command> <arguments>".
const FAILS = 'if [[ -n "$FAIL" && "${0##*/} $*" == $FAIL ]]; then';

function stub(name: string, body: string) {
  const p = join(bin, name);
  writeFileSync(p, `#!/bin/bash\n${body}\n`);
  chmodSync(p, 0o755);
}

// Written once: macOS checks every new executable at its first run. What varies is in the environment.
beforeAll(() => {
  bin = mkdtempSync(join(tmpdir(), "cartoline-block-bin-"));
  // Active units are files in units/.
  stub(
    "systemctl",
    `${FAILS} exit 1; fi
verb=$1; shift; [ "$1" = --quiet ] && shift
case "$verb" in
  cat) [ "$UNIT" = yes ] ;;
  stop) for u in "$@"; do rm -f "$UNIT_DIR/$u"; done ;;
  start) for u in "$@"; do touch "$UNIT_DIR/$u"; done ;;
  is-active) [ -e "$UNIT_DIR/$1" ] ;;
  *) exit 9 ;;
esac`,
  );
  stub("runuser", '[ "$1 $2 $3" = "-u cartoline --" ] || exit 9\nshift 3\nexec "$@"');
  for (const c of ["date", "mkdir", "mv", "cmp", "sync"]) stub(c, `${FAILS} exit 1; fi\nPATH=/usr/bin:/bin exec ${c} "$@"`);
  // A failing copy leaves half a file, like a full disk.
  stub("cp", `${FAILS} echo half > "\${@: -1}"; exit 1; fi\nPATH=/usr/bin:/bin exec cp "$@"`);
});
afterAll(() => rmSync(bin, { recursive: true, force: true }));

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "cartoline-block-")));
  data = join(root, "data");
  units = join(root, "units");
  for (const d of [join(data, "backups"), units]) mkdirSync(d, { recursive: true });
  writeFileSync(join(data, "backups", B), "BACKUP");
  for (const f of FILES) writeFileSync(join(data, f), `old ${f}`);
  for (const u of [APP, TIMER]) writeFileSync(join(units, u), "");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function run(opts: { file?: string; fail?: string; unit?: boolean; realCheck?: boolean } = {}) {
  const cmd = block
    .replace(/^B=.*$/m, `B=${opts.file ?? B}`)
    .replace("/media/hdd-data/cartoline", data)
    .replace(CHECK, opts.realCheck ? REAL_CHECK : "true");
  const r = spawnSync("bash", ["-c", cmd], {
    encoding: "utf8",
    env: { PATH: `${bin}:/usr/bin:/bin`, HOME: root, UNIT_DIR: units, UNIT: opts.unit === false ? "no" : "yes", FAIL: opts.fail ?? "" },
  });
  const old = readdirSync(data).filter((n) => n.startsWith("prima-del-ripristino-"));
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
    old,
    aside: old.flatMap((d) => readdirSync(join(data, d))).sort(),
    active: readdirSync(units).sort(),
  };
}
const inPlace = () => FILES.filter((f) => existsSync(join(data, f)));
const untouched = () => {
  for (const f of FILES) expect(readFileSync(join(data, f), "utf8")).toBe(`old ${f}`);
};

describe("restore block of docs/backup-restore.md", () => {
  it("is found, and holds the commands the tests replace", () => {
    expect(block).toContain(CHECK);
    expect(block).toMatch(/^B=[\w.-]+\.db$/m); // a placeholder without < >, which bash would take as a redirection
    expect(block).toContain("cd /media/hdd-data/cartoline\n");
  });

  it("restores a real backup, sets the old files aside and starts both units", () => {
    const real = join(data, "backups", "real.db");
    runImport({ dbPath: real, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
    const r = run({ file: "real.db", realCheck: true });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("Backup ripristinabile");
    expect(r.stdout).toContain(`Ripristino completato. Il database precedente è in ${join(data, r.old[0]!)}`);
    expect(readFileSync(join(data, "cartoline.db")).equals(readFileSync(real))).toBe(true);
    expect(inPlace()).toEqual(["cartoline.db"]);
    expect(r.aside).toEqual(FILES);
    expect(r.active).toEqual([APP, TIMER]);
  }, 30_000);

  it("works without the backup units, and never mentions them", () => {
    rmSync(join(units, TIMER));
    const ok = run({ unit: false });
    expect(ok.status).toBe(0);
    expect(ok.active).toEqual([APP]);
    const ko = run({ unit: false, fail: "cmp *" });
    expect(ko.status).not.toBe(0);
    expect(ko.stderr).not.toContain(TIMER);
    expect(ko.active).toEqual([]);
  });

  it("stops nothing for a wrong name or a file that is not a backup", () => {
    const typo = run({ file: "nightly-typo.db" });
    expect(typo.status).toBe(1);
    expect(typo.stderr).toContain("Nulla è stato modificato");
    writeFileSync(join(data, "backups", "junk.db"), "not a database, really not one");
    const junk = run({ file: "junk.db", realCheck: true });
    expect(junk.status).toBe(1);
    expect(junk.stderr).toContain("backup non ripristinabile");
    for (const r of [typo, junk]) {
      expect(r.active).toEqual([APP, TIMER]);
      expect(r.old).toEqual([]);
    }
    untouched();
  }, 30_000);

  it.each([
    "systemctl stop cartoline-backup.timer*",
    "systemctl stop cartoline",
    "date *",
    "mkdir *",
    "mv -- cartoline.db *",
  ])("failing before anything is moved (%s): starts the units again and says so", (fail) => {
    const r = run({ fail });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("Ripristino annullato: il database non è stato toccato");
    expect(r.stderr).toContain("Riavviate: cartoline cartoline-backup.timer");
    expect(r.active).toEqual([APP, TIMER]);
    expect(r.old).toEqual([]); // not even an empty directory stays
    untouched();
  });

  it("says when a unit does not start again", () => {
    const r = run({ fail: "systemctl st[oa]* cartoline" }); // neither stop nor start works
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("Errore: cartoline non riparte");
    expect(r.stderr).toContain("Riavviate: cartoline-backup.timer");
    untouched();
  });

  it.each([
    ["mv -- cartoline.db-wal *", 3, ["cartoline.db"]],
    ["mv -- cartoline.db-shm *", 3, ["cartoline.db", "cartoline.db-wal"]],
    ["cp *", 4, FILES],
    ["cmp *", 4, FILES],
    ["sync*", 4, FILES],
    ["systemctl start cartoline", 5, FILES],
  ])("failing afterwards (%s): nothing is started, and the message has step, units and directory", (fail, step, aside) => {
    const r = run({ fail });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(`Ripristino non completato: interrotto al passo ${step}`);
    expect(r.stderr).toContain("Unità ferme: cartoline cartoline-backup.timer");
    expect(r.stderr).toContain(`Il database precedente è in ${join(data, r.old[0]!)}`);
    expect(r.stderr).toContain("To go back");
    expect(r.stdout).not.toContain("Ripristino completato");
    expect(r.active).toEqual([]);
    expect(r.aside).toEqual(aside);
  });

  it("when only the timer does not start, names only the timer", () => {
    const r = run({ fail: "systemctl start cartoline-backup.timer" });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/interrotto al passo 5[\s\S]*Unità ferme: cartoline-backup\.timer\n/);
    expect(r.active).toEqual([APP]);
    expect(readFileSync(join(data, "cartoline.db"), "utf8")).toBe("BACKUP");
  });

  it("never starts the app on half a copy, even if there was no database to set aside", () => {
    for (const f of FILES) rmSync(join(data, f));
    const r = run({ fail: "cp *" });
    expect(r.stderr).toContain("interrotto al passo 4");
    expect(r.active).toEqual([]);
  });

  it("shellcheck clean", (ctx) => {
    if (spawnSync("shellcheck", ["--version"]).error) return ctx.skip();
    const script = join(root, "block.sh");
    writeFileSync(script, "#!/bin/bash\nset -euo pipefail\n");
    appendFileSync(script, block.split("\n").slice(1, -1).join("\n") + "\n");
    const r = spawnSync("shellcheck", [script], { encoding: "utf8" });
    expect(r.stdout + r.stderr).toBe("");
  });
});
