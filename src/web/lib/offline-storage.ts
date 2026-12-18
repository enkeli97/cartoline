import type { OutboxEntry } from "./outbox.js";

/** Where the offline copy and the queue live. An interface so the logic is tested without a browser. */
export interface OfflineStorage {
  getCache<T>(key: string): Promise<T | undefined>;
  putCache(key: string, value: unknown): Promise<void>;
  /** Changes a cached value in one step; does nothing if it is not there. */
  updateCache<T>(key: string, change: (value: T) => T): Promise<void>;
  deleteCache(key: string): Promise<void>;
  entries(): Promise<OutboxEntry[]>;
  putEntry(entry: OutboxEntry): Promise<void>;
  /** Removes the entry (or puts `next` in its place), unless another write replaced `rev` meanwhile. */
  settleEntry(key: string, rev: string, next: OutboxEntry | null): Promise<void>;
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
    if (this.#outbox.get(key)?.rev !== rev) return;
    if (next) this.#outbox.set(key, next);
    else this.#outbox.delete(key);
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
        if (next) s.put(next);
        else s.delete(key);
      };
    });
  }
}

/**
 * IndexedDB, tried twice; if it does not work at all (blocked, disk full) the session goes on in
 * memory, so the app never breaks online. What was already stored stays there for the next start.
 */
export function browserStorage(): OfflineStorage {
  const idb = new IdbStorage();
  let memory: MemoryStorage | null = null;
  async function run<T>(op: (s: OfflineStorage) => Promise<T>): Promise<T> {
    if (memory) return op(memory);
    try {
      return await op(idb);
    } catch (e) {
      console.error("offline storage failed, trying again", e);
      idb.reconnect();
    }
    try {
      return await op(idb);
    } catch (e) {
      console.error("offline storage not available, using memory", e);
      return op((memory ??= new MemoryStorage()));
    }
  }
  return {
    getCache: <T>(key: string) => run((s) => s.getCache<T>(key)),
    putCache: (key, value) => run((s) => s.putCache(key, value)),
    updateCache: <T>(key: string, change: (value: T) => T) => run((s) => s.updateCache(key, change)),
    deleteCache: (key) => run((s) => s.deleteCache(key)),
    entries: () => run((s) => s.entries()),
    putEntry: (entry) => run((s) => s.putEntry(entry)),
    settleEntry: (key, rev, next) => run((s) => s.settleEntry(key, rev, next)),
  };
}
