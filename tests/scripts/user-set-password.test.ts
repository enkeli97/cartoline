import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb } from "../../src/server/db/index.js";
import { getPasswordHash, verifyPassword } from "../../src/server/oauth/password.js";
import { upsertUser } from "../../src/server/users.js";
import { cli, readLine } from "../../scripts/user-set-password.js";

const PW = "correct horse battery";
let dir: string;
let dbPath: string;
let out: string[];
let err: string[];
const exit = ((code: number) => {
  throw new Error(`exit:${code}`);
}) as (code: number) => never;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-setpw-"));
  dbPath = join(dir, "t.db");
  const db = openDb(dbPath);
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "a@x" });
  closeDb(db);
  out = [];
  err = [];
  vi.spyOn(console, "log").mockImplementation((...a) => void out.push(a.join(" ")));
  vi.spyOn(console, "error").mockImplementation((...a) => void err.push(a.join(" ")));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

const stored = () => {
  const db = openDb(dbPath);
  try {
    return getPasswordHash(db, "antonio");
  } finally {
    closeDb(db);
  }
};

describe("user-set-password CLI", () => {
  it("sets the password from stdin and never prints it", async () => {
    await cli(["--user", "antonio", "--db", dbPath, "--stdin"], exit, Readable.from([`${PW}\n`]));
    expect(out).toEqual(["Password di Antonio impostata."]);
    expect((out.join() + err.join()).includes(PW)).toBe(false);
    expect(await verifyPassword(PW, stored())).toBe(true);
  });

  it("keeps other whitespace in the password", async () => {
    await cli(["--user", "antonio", "--db", dbPath, "--stdin"], exit, Readable.from([` ${PW} \n`]));
    expect(await verifyPassword(` ${PW} `, stored())).toBe(true);
  });

  it("refuses --password and exits 1", async () => {
    await expect(cli(["--user", "antonio", "--db", dbPath, "--password", "x"], exit)).rejects.toThrow("exit:1");
    expect(err.join("\n")).toContain("Uso:");
    expect(stored()).toBeNull();
  });

  it("errors on a short password, unknown user, or missing args", async () => {
    await expect(cli(["--user", "antonio", "--db", dbPath, "--stdin"], exit, Readable.from(["short\n"]))).rejects.toThrow("exit:1");
    expect(err.join("\n")).toContain("La password deve avere tra 12 e 200 caratteri");
    await expect(cli(["--user", "nobody", "--db", dbPath, "--stdin"], exit, Readable.from([`${PW}\n`]))).rejects.toThrow("exit:1");
    expect(err.join("\n")).toContain("Utente non trovato");
    await expect(cli(["--db", dbPath, "--stdin"], exit)).rejects.toThrow("exit:1");
  });

  it("refuses a --db path that does not exist and creates nothing", async () => {
    const missing = join(dir, "missing.db");
    await expect(cli(["--user", "antonio", "--db", missing, "--stdin"], exit, Readable.from([`${PW}\n`]))).rejects.toThrow("exit:1");
    expect(err.join("\n")).toContain("non esiste");
    expect(existsSync(missing)).toBe(false);
  });

  it("readLine reads exactly one line", async () => {
    expect(await readLine(Readable.from(["abc\ndef\n"]))).toBe("abc");
    expect(await readLine(Readable.from(["abc"]))).toBe("abc");
  });
});
