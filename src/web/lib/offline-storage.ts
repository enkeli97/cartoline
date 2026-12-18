import type { OutboxEntry } from "./outbox.js";

/**
 * Where the offline copy and the queue live. An interface so the logic is tested without a browser.
 * For `Sync` the cache methods never reject (see `browserStorage`).
 */
export interface OfflineStorage {
  getCache<T>(key: string): Promise<T | undefined>;
  putCache(key: string, value: unknown): Promise<void>;
  /** Changes a cached value in one step; does nothing if it is not there. */
  updateCache<T>(key: string, change: (value: T) => T): Promise<void>;
  deleteCache(key: string): Promise<void>;
  entries(): Promise<OutboxEntry[]>;
  putEntry(entry: OutboxEntry): Promise<void>;
  /** Removes the entry (or puts `next` in its place, its key may differ), unless another write replaced `rev` meanwhile. */
  settleEntry(key: string, rev: string, next: OutboxEntry | null): Promise<void>;
}

function settleIn(outbox: Map<string, OutboxEntry>, key: string, rev: string, next: OutboxEntry | null): void {
  if (outbox.get(key)?.rev !== rev) return;
  if (next?.key !== key) outbox.delete(key);
  if (next) outbox.set(next.key, next);
}

export class MemoryStorage implements OfflineStorage {
  #cache = new Map<string, unknown>();
  #outbox = new Map<string, OutboxEntry>();

  async getCache<T>(key: string) {
    return this.#cache.get(key) as T | undefined;
  }
  async putCache(key: string, value: unknown) {
    this.#cache.set(key, value);
  }
  async updateCache<T>(key: string, change: (value: T) => T) {
    if (this.#cache.has(key)) this.#cache.set(key, change(this.#cache.get(key) as T));
  }
  async deleteCache(key: string) {
    this.#cache.delete(key);
  }
  async entries() {
    return [...this.#outbox.values()];
  }
  async putEntry(entry: OutboxEntry) {
    this.#outbox.set(entry.key, entry);
  }
  async settleEntry(key: string, rev: string, next: OutboxEntry | null) {
    settleIn(this.#outbox, key, rev, next);
  }
}

const DB_NAME = "cartoline";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore("cache");
      req.result.createObjectStore("outbox", { keyPath: "key" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("offline storage blocked by another tab"));
  });
}

export class IdbStorage implements OfflineStorage {
  #db: Promise<IDBDatabase> | null = null;

  /** One transaction on one store; resolves once it is committed. */
  async #run<T>(store: "cache" | "outbox", mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
    const db = await (this.#db ??= openDatabase());
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = work(tx.objectStore(store));
      tx.oncomplete = () => resolve(req?.result as T);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  }
  /** Safari can drop the connection of an app that was suspended: the next call opens a new one. */
  reconnect() {
    this.#db?.then((db) => db.close()).catch(() => undefined); // it never opened: nothing to close
    this.#db = null;
  }

  getCache<T>(key: string) {
    return this.#run<T | undefined>("cache", "readonly", (s) => s.get(key));
  }
  async putCache(key: string, value: unknown) {
    await this.#run("cache", "readwrite", (s) => void s.put(value, key));
  }
  async updateCache<T>(key: string, change: (value: T) => T) {
    await this.#run("cache", "readwrite", (s) => {
      const req = s.get(key);
      req.onsuccess = () => {
        if (req.result !== undefined) s.put(change(req.result as T), key);
      };
    });
  }
  async deleteCache(key: string) {
    await this.#run("cache", "readwrite", (s) => void s.delete(key));
  }
  entries() {
    return this.#run<OutboxEntry[]>("outbox", "readonly", (s) => s.getAll() as IDBRequest<OutboxEntry[]>);
  }
  async putEntry(entry: OutboxEntry) {
    await this.#run("outbox", "readwrite", (s) => void s.put(entry));
  }
  async settleEntry(key: string, rev: string, next: OutboxEntry | null) {
    await this.#run("outbox", "readwrite", (s) => {
      const req = s.get(key) as IDBRequest<OutboxEntry | undefined>;
      req.onsuccess = () => {
        if (req.result?.rev !== rev) return;
        if (next?.key !== key) s.delete(key);
        if (next) s.put(next);
      };
    });
  }
  async dropUpTo(key: string, at: string) {
    await this.#run("outbox", "readwrite", (s) => {
      const req = s.get(key) as IDBRequest<OutboxEntry | undefined>;
      req.onsuccess = () => {
        if (req.result && req.result.at <= at) s.delete(key);
      };
    });
  }
}

type Disk = OfflineStorage & {
  reconnect(): void;
  /** Removes the entry under `key`, whatever its `rev`, unless it is newer than `at`. */
  dropUpTo(key: string, at: string): Promise<void>;
};

/**
 * IndexedDB, with every operation limited in time and tried twice. The two halves fail apart:
 * - the cache never throws: what cannot be written is kept for this session, what cannot be read is
 *   not there;
 * - the queue goes on in memory with the entries it held, and `onVolatile` tells that they will not
 *   survive closing the app. What is still on the disk is sent at the next start.
 */
export function browserStorage({ idb = new IdbStorage(), onVolatile, timeoutMs = 3000 }: { idb?: Disk; onVolatile: () => void; timeoutMs?: number }): OfflineStorage {
  function inTime<T>(work: Promise<T>): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("offline storage does not answer")), timeoutMs);
      work.then(resolve, reject).finally(() => clearTimeout(timer));
    });
  }
  async function onDisk<T>(op: (s: Disk) => Promise<T>): Promise<T> {
    try {
      return await inTime(op(idb));
    } catch (e) {
      console.error("offline storage failed, trying again", e);
      idb.reconnect();
    }
    return inTime(op(idb));
  }

  const unsaved = new Map<string, unknown>();

  let memory: MemoryStorage | null = null;
  // The queue as this tab last saw it on the disk: what `memory` starts from.
  let known = new Map<string, OutboxEntry>();
  let writes = 0;
  async function queue<T>(op: (s: OfflineStorage) => Promise<T>, done: (result: T) => void): Promise<T> {
    if (!memory) {
      try {
        const result = await onDisk(op);
        done(result);
        return result;
      } catch (e) {
        console.error("offline storage not available, the queue goes on in memory", e);
      }
    }
    if (!memory) {
      memory = new MemoryStorage();
      for (const entry of known.values()) void memory.putEntry(entry);
      onVolatile();
    }
    return op(memory);
  }

  /**
   * In memory since a failure, the disk may still hold an entry that is done with, and would send it
   * at the next start: this one or, if it never got there, the older one it replaced. A newer one
   * under the same key is another tab's, still to be sent.
   */
  async function clearDisk(queued: MemoryStorage, key: string, rev: string, next: OutboxEntry | null): Promise<void> {
    const entry = (await queued.entries()).find((e) => e.key === key && e.rev === rev);
    await onDisk((s) => (entry && !next ? s.dropUpTo(key, entry.at) : s.settleEntry(key, rev, next)));
  }

  return {
    async getCache<T>(key: string) {
      if (unsaved.has(key)) return unsaved.get(key) as T;
      try {
        return await onDisk((s) => s.getCache<T>(key));
      } catch (e) {
        console.error("cache not readable", e);
        return undefined;
      }
    },
    async putCache(key, value) {
      try {
        await onDisk((s) => s.putCache(key, value));
        unsaved.delete(key);
      } catch (e) {
        console.error("cache not writable", e);
        unsaved.set(key, value);
      }
    },
    async updateCache<T>(key: string, change: (value: T) => T) {
      if (unsaved.has(key)) return void unsaved.set(key, change(unsaved.get(key) as T));
      await onDisk((s) => s.updateCache(key, change)).catch((e) => console.error("cache not writable", e));
    },
    async deleteCache(key) {
      unsaved.delete(key);
      await onDisk((s) => s.deleteCache(key)).catch((e) => console.error("cache not writable", e));
    },
    entries() {
      const before = writes;
      return queue((s) => s.entries(), (all) => {
        if (writes === before) known = new Map(all.map((e) => [e.key, e]));
      });
    },
    putEntry(entry) {
      writes++;
      return queue((s) => s.putEntry(entry), () => {
        writes++;
        known.set(entry.key, entry);
      });
    },
    settleEntry(key, rev, next) {
      writes++;
      if (memory) void clearDisk(memory, key, rev, next).catch((e) => console.error("entry not settled on the disk", e));
      return queue((s) => s.settleEntry(key, rev, next), () => {
        writes++;
        settleIn(known, key, rev, next);
      });
    },
  };
}
