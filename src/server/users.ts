import { eq, sql } from "drizzle-orm";
import type { Db } from "./db/index.js";
import { users } from "./db/schema.js";
import { ConflictError, NotFoundError } from "./errors.js";

export type User = { id: string; name: string; tailscaleLogin: string };

export function upsertUser(db: Db, u: User): void {
  db.insert(users)
    .values(u)
    .onConflictDoUpdate({
      target: users.id,
      set: { name: sql`excluded.name`, tailscaleLogin: sql`excluded.tailscale_login` },
    })
    .run();
}

export function listUsers(db: Db): User[] {
  return db
    .select({ id: users.id, name: users.name, tailscaleLogin: users.tailscaleLogin })
    .from(users)
    .orderBy(users.id)
    .all();
}

export function setTailscaleLogin(db: Db, userId: string, login: string): void {
  if (!db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get())
    throw new NotFoundError("Utente non trovato");
  const holder = db.select({ id: users.id }).from(users).where(eq(users.tailscaleLogin, login)).get();
  if (holder && holder.id !== userId) throw new ConflictError("Login già assegnato a un altro utente", [holder.id]);
  db.update(users).set({ tailscaleLogin: login }).where(eq(users.id, userId)).run();
}
