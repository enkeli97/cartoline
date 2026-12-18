import { createAdaptorServer } from "@hono/node-server";
import { lstatSync, unlinkSync } from "node:fs";
import type { Server } from "node:http";
import { connect } from "node:net";

/** A unix socket path, or a TCP port on 127.0.0.1 (never another address). */
export type ListenTarget = { path: string } | { port: number };

/** A listener that could not start; the message is Italian. */
export class ListenError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ListenError";
  }
}

/** Who is behind a socket file: "live" if something accepts connections, else the error code. */
function probe(path: string): Promise<string> {
  return new Promise((resolve) => {
    const c = connect({ path });
    c.once("connect", () => {
      c.destroy();
      resolve("live");
    });
    c.once("error", (err: NodeJS.ErrnoException) => resolve(err.code ?? "errore sconosciuto"));
  });
}

/** Runs a file operation on the socket path; a failure (e.g. EACCES) becomes a ListenError. */
function onPath<T>(path: string, op: () => T): T {
  try {
    return op();
  } catch (err) {
    throw new ListenError(`impossibile preparare il socket ${path} (${(err as NodeJS.ErrnoException).code ?? String(err)}).`);
  }
}

/**
 * Removes a socket left behind by a crash. Never removes a live socket or any other kind of file.
 * Assumes a single starter (one systemd unit): two processes starting at the same moment could both
 * find the socket dead, and the second could remove the one the first has just created.
 */
async function clearStaleSocket(path: string): Promise<void> {
  // lstat: a symlink is refused, not followed.
  const st = onPath(path, () => lstatSync(path, { throwIfNoEntry: false }));
  if (!st) return;
  if (!st.isSocket()) throw new ListenError(`${path} esiste e non è un socket: non lo tocco.`);
  const state = await probe(path);
  if (state === "live") throw new ListenError(`il socket ${path} è già in uso da un altro processo.`);
  if (state === "ENOENT") return;
  if (state !== "ECONNREFUSED") throw new ListenError(`impossibile controllare il socket ${path} (${state}).`);
  onPath(path, () => unlinkSync(path));
}

/** Starts an HTTP server and resolves once it listens; rejects with ListenError if it cannot. */
export async function listen(
  fetch: Parameters<typeof createAdaptorServer>[0]["fetch"],
  target: ListenTarget,
): Promise<Server> {
  const isUnix = "path" in target;
  if (isUnix) await clearStaleSocket(target.path);
  const server = createAdaptorServer({ fetch }) as Server;
  await new Promise<void>((resolve, reject) => {
    const onError = (err: NodeJS.ErrnoException) =>
      reject(new ListenError(`impossibile ascoltare su ${isUnix ? target.path : `127.0.0.1:${target.port}`} (${err.code ?? err.message}).`));
    server.once("error", onError);
    server.once("listening", () => {
      server.off("error", onError);
      resolve();
    });
    if (!isUnix) {
      server.listen(target.port, "127.0.0.1");
      return;
    }
    // listen() binds a path synchronously, so the socket is created closed to group and others:
    // there is no moment in which it is open and waits for a chmod.
    const umask = process.umask(0o077);
    try {
      server.listen({ path: target.path });
    } finally {
      process.umask(umask);
    }
  });
  return server;
}
