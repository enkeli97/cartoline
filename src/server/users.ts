import { sql } from "drizzle-orm";
import type { Db } from "./db/index.js";
import { users } from "./db/schema.js";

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
