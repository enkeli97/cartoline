import { mkdtempSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb, type Db } from "../../../src/server/db/index.js";
import { BadRequestError, NotFoundError, TooBusyError } from "../../../src/server/errors.js";
import {
  getPasswordHash,
  hashPassword,
  setPassword,
  verifyPassword,
} from "../../../src/server/oauth/password.js";
import { upsertUser } from "../../../src/server/users.js";

const PW = "correct horse battery";

let dir: string;
let dbPath: string;
let db: Db;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-pw-"));
  dbPath = join(dir, "t.db");
  db = openDb(dbPath);
  upsertUser(db, { id: "antonio", name: "Antonio", tailscaleLogin: "a@x" });
  upsertUser(db, { id: "francesca", name: "Francesca", tailscaleLogin: "f@x" });
});
afterEach(() => {
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

describe("password hashing", () => {
  it("produces the documented format", async () => {
    const h = await hashPassword(PW);
    expect(h).toMatch(/^scrypt\$17\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await hashPassword(PW)).not.toBe(h);
  });

  it("verifies right and wrong passwords", async () => {
    const h = await hashPassword(PW);
    expect(await verifyPassword(PW, h)).toBe(true);
    expect(await verifyPassword(PW + "x", h)).toBe(false);
  });

  it("rejects malformed stored hashes", async () => {
    expect(await verifyPassword(PW, "garbage")).toBe(false);
    expect(await verifyPassword(PW, "scrypt$17$8$1$AAAA")).toBe(false);
  });

  it("enforces 8-200 characters", async () => {
    await expect(hashPassword("a".repeat(7))).rejects.toThrow(BadRequestError);
    await expect(hashPassword("a".repeat(201))).rejects.toThrow("La password deve avere tra 8 e 200 caratteri");
    await expect(hashPassword("a".repeat(8))).resolves.toBeTypeOf("string");
    await expect(hashPassword("a".repeat(200))).resolves.toBeTypeOf("string");
  });

  it("unknown user still costs a hash (loose timing guard)", async () => {
    const h = await hashPassword(PW);
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    const time = async (stored: string | null) => {
      const t = performance.now();
      await verifyPassword("wrong password here", stored);
      return performance.now() - t;
    };
    const real: number[] = [];
    const unknown: number[] = [];
    for (let i = 0; i < 3; i++) {
      real.push(await time(h));
      unknown.push(await time(null));
    }
    expect(median(unknown)).toBeGreaterThan(median(real) * 0.5);
  });

  it("malformed hash and over-long password cost a hash too (loose timing guard)", async () => {
    const h = await hashPassword(PW);
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
    const time = async (plain: string, stored: string | null) => {
      const t = performance.now();
      const ok = await verifyPassword(plain, stored);
      return { ms: performance.now() - t, ok };
    };
    const real: number[] = [];
    const malformed: number[] = [];
    const tooLong: number[] = [];
    for (let i = 0; i < 3; i++) {
      real.push((await time("wrong password here", h)).ms);
      const m = await time(PW, "garbage");
      expect(m.ok).toBe(false);
      malformed.push(m.ms);
      const l = await time("a".repeat(201), h);
      expect(l.ok).toBe(false);
      tooLong.push(l.ms);
    }
    expect(median(malformed)).toBeGreaterThan(median(real) * 0.5);
    expect(median(tooLong)).toBeGreaterThan(median(real) * 0.5);
  });

  it("rejects the 6th concurrent hash with TooBusyError", async () => {
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => hashPassword(PW)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(5);
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.reason).toBeInstanceOf(TooBusyError);
  }, 30_000);
});

describe("setPassword / getPasswordHash", () => {
  it("stores a hash and reads it back by username", async () => {
    expect(getPasswordHash(db, "antonio")).toBeNull();
    await setPassword(db, "antonio", PW);
    const stored = getPasswordHash(db, "antonio")!;
    expect(stored).toMatch(/^scrypt\$17\$8\$1\$/);
    expect(await verifyPassword(PW, stored)).toBe(true);
    expect(getPasswordHash(db, "francesca")).toBeNull();
  });

  it("replaces an existing password", async () => {
    await setPassword(db, "antonio", PW);
    await setPassword(db, "antonio", "another long password");
    expect(await verifyPassword("another long password", getPasswordHash(db, "antonio"))).toBe(true);
    expect(await verifyPassword(PW, getPasswordHash(db, "antonio"))).toBe(false);
  });

  it("unknown user: NotFoundError on set, null on get", async () => {
    await expect(setPassword(db, "nobody", PW)).rejects.toThrow(NotFoundError);
    await expect(setPassword(db, "nobody", PW)).rejects.toThrow("Utente non trovato");
    expect(getPasswordHash(db, "nobody")).toBeNull();
  });

  it("never writes the plaintext to the database files", async () => {
    await setPassword(db, "antonio", PW);
    db.$client.pragma("wal_checkpoint(TRUNCATE)");
    for (const f of [dbPath, `${dbPath}-wal`]) {
      if (existsSync(f)) expect(readFileSync(f).includes(Buffer.from(PW))).toBe(false);
    }
  });
});
