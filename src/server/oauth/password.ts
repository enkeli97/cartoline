import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Db } from "../db/index.js";
import { userCredentials, users } from "../db/schema.js";
import { BadRequestError, NotFoundError, TooBusyError } from "../errors.js";

const LOG_N = 17;
const R = 8;
const P = 1;
const KEYLEN = 64;
const SALT_LEN = 16;
const MAXMEM = 256 * 1024 * 1024;
const MAX_WAITING = 4;

function derive(plain: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(plain, salt, KEYLEN, { N: 2 ** LOG_N, r: R, p: P, maxmem: MAXMEM }, (e, key) =>
      e ? reject(e) : resolve(key),
    ),
  );
}

// One hash at a time (each takes ~128 MiB); at most MAX_WAITING more may queue.
let running = false;
const waiters: Array<() => void> = [];

async function enqueue<T>(job: () => Promise<T>): Promise<T> {
  if (running) {
    if (waiters.length >= MAX_WAITING) throw new TooBusyError("Server occupato: riprova tra poco");
    await new Promise<void>((resolve) => waiters.push(resolve));
  } else {
    running = true;
  }
  try {
    return await job();
  } finally {
    const next = waiters.shift();
    if (next) next();
    else running = false;
  }
}

/** Hashes a password as `scrypt$17$8$1$<salt b64>$<hash b64>`. */
export async function hashPassword(plain: string): Promise<string> {
  if (plain.length < 12 || plain.length > 200)
    throw new BadRequestError("La password deve avere tra 12 e 200 caratteri");
  const salt = randomBytes(SALT_LEN);
  const key = await enqueue(() => derive(plain, salt));
  return `scrypt$${LOG_N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

// Verified against when the user is unknown or has no password, so timing does not reveal it.
export const DUMMY_HASH = `scrypt$${LOG_N}$${R}$${P}$${Buffer.alloc(SALT_LEN, 1).toString("base64")}$${Buffer.alloc(KEYLEN, 2).toString("base64")}`;

function parseHash(h: string): { salt: Buffer; expected: Buffer } | null {
  const parts = h.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt" || parts[1] !== String(LOG_N) || parts[2] !== String(R) || parts[3] !== String(P))
    return null;
  const salt = Buffer.from(parts[4]!, "base64");
  const expected = Buffer.from(parts[5]!, "base64");
  return salt.length === SALT_LEN && expected.length === KEYLEN ? { salt, expected } : null;
}

/**
 * Constant-time check. A null or malformed stored hash, or a password over 200 characters,
 * still costs one derivation (against DUMMY_HASH) and returns false.
 */
export async function verifyPassword(plain: string, stored: string | null): Promise<boolean> {
  const parsed = stored === null || plain.length > 200 ? null : parseHash(stored);
  const { salt, expected } = parsed ?? parseHash(DUMMY_HASH)!;
  const actual = await enqueue(() => derive(plain, salt));
  return timingSafeEqual(actual, expected) && parsed !== null;
}

export async function setPassword(db: Db, userId: string, plain: string): Promise<void> {
  if (!db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get())
    throw new NotFoundError("Utente non trovato");
  const passwordHash = await hashPassword(plain);
  const updatedAt = new Date().toISOString();
  db.insert(userCredentials)
    .values({ userId, passwordHash, updatedAt })
    .onConflictDoUpdate({ target: userCredentials.userId, set: { passwordHash, updatedAt } })
    .run();
}

/** Stored hash for a username (`users.id`), or null if unknown or without a password. */
export function getPasswordHash(db: Db, username: string): string | null {
  return (
    db
      .select({ h: userCredentials.passwordHash })
      .from(userCredentials)
      .where(eq(userCredentials.userId, username))
      .get()?.h ?? null
  );
}
