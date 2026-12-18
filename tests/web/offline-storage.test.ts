import { beforeEach, describe, expect, it, vi } from "vitest";
import { browserStorage, MemoryStorage } from "../../src/web/lib/offline-storage.js";
import type { OutboxEntry } from "../../src/web/lib/outbox.js";

// The disk is a MemoryStorage whose operations can be made to fail or hang.
type Op = "getCache" | "putCache" | "updateCache" | "deleteCache" | "entries" | "putEntry" | "settleEntry" | "dropUpTo";
class Disk extends MemoryStorage {
  reconnect = vi.fn();
  async dropUpTo(key: string, at: string) {
    const entry = (await this.entries()).find((e) => e.key === key);
    if (entry && entry.at <= at) await this.settleEntry(key, entry.rev, null);
  }
}
let disk: Disk;
let bad: Map<Op, "fail" | "hang" | "fail once">;
let onVolatile: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  disk = new Disk();
  bad = new Map();
  onVolatile = vi.fn<() => void>();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
function open() {
  const idb = new Proxy(disk, {
    get(target, name) {
      const fn = Reflect.get(target, name) as (...a: unknown[]) => unknown;
      return (...args: unknown[]) => {
        const how = bad.get(name as Op);
        if (how === "fail once") bad.delete(name as Op);
        if (how === "hang") return new Promise(() => {});
        if (how) return Promise.reject(new Error("QuotaExceededError"));
        return fn.apply(target, args);
      };
    },
  });
  return browserStorage({ idb, onVolatile, timeoutMs: 10 });
}
const note = (id: string): OutboxEntry => ({
  kind: "note", key: id, rev: id, userId: "antonio", userName: "Antonio", tripId: "t", stopId: "s", title: "S", at: "2026-01-01T00:00:00.000Z", noteId: id, body: id,
});
const keys = async (s: { entries(): Promise<OutboxEntry[]> }) => (await s.entries()).map((e) => e.key);

describe("browserStorage", () => {
  it("a connection dropped by the browser is opened again", async () => {
    const s = open();
    bad.set("putEntry", "fail once");
    await s.putEntry(note("a"));
    expect(disk.reconnect).toHaveBeenCalledTimes(1);
    expect(await keys(disk)).toEqual(["a"]);
    expect(onVolatile).not.toHaveBeenCalled();
  });

  for (const how of ["fail", "hang"] as const) {
    it(`a cache that ${how}s leaves the queue on the disk`, async () => {
      const s = open();
      await s.putEntry(note("a"));
      for (const op of ["getCache", "putCache", "updateCache", "deleteCache"] as const) bad.set(op, how);
      await s.putCache("trip", { v: 1 });
      await s.updateCache<{ v: number }>("trip", (c) => ({ v: c.v + 1 }));
      expect(await s.getCache("trip")).toEqual({ v: 2 }); // kept for this session
      expect(await s.getCache("other")).toBeUndefined();
      await s.deleteCache("trip");
      expect(await s.getCache("trip")).toBeUndefined();
      await s.putEntry(note("b"));
      expect(await keys(disk)).toEqual(["a", "b"]);
      expect(onVolatile).not.toHaveBeenCalled();
    });

    it(`an outbox that ${how}s goes on in memory with what it held, and says so once`, async () => {
      const s = open();
      await disk.putEntry(note("before"));
      expect(await keys(s)).toEqual(["before"]);
      await s.putEntry(note("a"));
      bad.set("putEntry", how);
      await Promise.all([s.putEntry(note("b")), s.putEntry(note("c"))]);
      expect((await keys(s)).sort()).toEqual(["a", "b", "before", "c"]);
      expect(onVolatile).toHaveBeenCalledTimes(1);
      // Sent from memory: it must not be sent again from the disk at the next start.
      await s.settleEntry("a", "a", null);
      expect((await keys(s)).sort()).toEqual(["b", "before", "c"]);
      expect(await keys(disk)).toEqual(["before"]);
    });
  }

  it("in memory, what was sent also clears an older version on the disk, not a newer one of another tab", async () => {
    const at = (rev: string, time: string): OutboxEntry => ({ ...note("k"), rev, at: `2026-01-01T${time}:00.000Z` });
    const s = open();
    await s.putEntry(at("old", "10:00"));
    bad.set("putEntry", "fail");
    await s.putEntry(at("new", "11:00"));
    await s.settleEntry("k", "new", null);
    expect(await keys(disk)).toEqual([]);
    await s.putEntry(at("next", "12:00"));
    await disk.putEntry(at("other tab", "13:00"));
    await s.settleEntry("k", "next", null);
    expect(await keys(disk)).toEqual(["k"]);
  });

  it("in memory, clearing the disk is tried again on a new connection", async () => {
    const s = open();
    await s.putEntry(note("a"));
    bad.set("putEntry", "fail");
    await s.putEntry(note("b"));
    disk.reconnect.mockClear();
    bad.set("dropUpTo", "fail once");
    await s.settleEntry("a", "a", null);
    await vi.waitFor(async () => expect(await keys(disk)).toEqual([]));
    expect(disk.reconnect).toHaveBeenCalledTimes(1);
  });

  it("an entry can move to another key", async () => {
    const s = open();
    await s.putEntry(note("a"));
    await s.settleEntry("a", "a", { ...note("a"), key: "z" });
    expect(await keys(s)).toEqual(["z"]);
    await s.settleEntry("z", "a", null);
    expect(await keys(s)).toEqual([]);
  });
});
