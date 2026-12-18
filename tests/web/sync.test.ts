import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runImport } from "../../scripts/import-dublino/main.js";
import { closeDb, openDb, type Db } from "../../src/server/db/index.js";
import { createWebApp } from "../../src/server/http/app.js";
import { loadTripDoc } from "../../src/server/trips/diary.js";
import { upsertUser } from "../../src/server/users.js";
import type { TripDoc } from "../../src/shared/trip.js";
import { api, ApiError, watchReachability } from "../../src/web/lib/api.js";
import { browserStorage, MemoryStorage, type OfflineStorage } from "../../src/web/lib/offline-storage.js";
import { applyEntries } from "../../src/web/lib/outbox.js";
import { Sync, type Loaded } from "../../src/web/lib/sync.js";

// The real API client against the real server, with a network that can fail in between.
const T = "dublino-2026";
type Net = "up" | "down" | "gateway" | "hung";
let dir: string;
let db: Db;
let net: Net;
let login: string;
let calls: string[];
/** Runs instead of the plain request, to lose an answer or hold it back. */
let intercept: ((path: string, method: string, go: () => Promise<Response>) => Promise<Response>) | null;
let clock: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cartoline-sync-"));
  const dbPath = join(dir, "t.db");
  runImport({ dbPath, htmlPath: "legacy/dublino_26_antonio_francesca.html" });
  db = openDb(dbPath);
  for (const id of ["antonio", "francesca"]) upsertUser(db, { id, name: id, tailscaleLogin: `${id}@example.com` });
  const app = createWebApp(db, { env: {} });
  net = "up";
  login = "antonio";
  calls = [];
  intercept = null;
  clock = Date.now() - 3_600_000;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (net === "down") throw new TypeError("Failed to fetch");
    if (net === "gateway") return new Response("bad gateway", { status: 502 });
    if (net === "hung") return new Promise<Response>(() => {});
    calls.push(`${init.method} ${path}`);
    const go = async () =>
      app.request(path, { ...init, headers: { ...(init.headers as object), "Tailscale-User-Login": `${login}@example.com` } });
    return intercept ? intercept(path, init.method!, go) : go();
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  closeDb(db);
  rmSync(dir, { recursive: true, force: true });
});

function open(storage: OfflineStorage = new MemoryStorage()) {
  const sync = new Sync({
    storage, api, graceMs: 30, uuid: randomUUID,
    now: () => new Date((clock += 1000)),
    lock: (fn) => fn(),
  });
  watchReachability((ok) => sync.reachable(ok));
  return { sync, storage };
}
/** The last thing the views were given to show. */
async function read(sync: Sync, id = T): Promise<Loaded<TripDoc>> {
  let last!: Loaded<TripDoc>;
  await sync.trip(id, (l) => (last = l));
  return last;
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const server = () => loadTripDoc(db, T)!;
const stops = () => server().days.flatMap((d) => d.stops);
const settled = async (sync: Sync) => {
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await sync.flush();
  }
};

describe("reading", () => {
  it("shows the last trip, list and people when the server is down or the proxy answers 502", async () => {
    const { sync, storage } = open();
    await sync.start();
    const online = await read(sync);
    expect(online.cached).toBeUndefined();
    await sync.trips(() => {});
    await sync.users(() => {});
    for (const state of ["down", "gateway"] as const) {
      net = state;
      const { sync: later } = open(storage);
      await later.start();
      expect(await read(later)).toEqual({ ...online, cached: true });
      const trips = vi.fn();
      await later.trips(trips);
      expect(trips.mock.lastCall![0].value[0].id).toBe(T);
      const users = vi.fn();
      await later.users(users);
      expect(users.mock.lastCall![0].value).toHaveLength(2);
      expect(get(later.offline)).toBe(true);
    }
  });

  it("shows the cached copy while the server is slow, then its answer: not offline, no reload", async () => {
    const { sync, storage } = open();
    await read(sync);
    const { sync: later } = open(storage);
    const flips: boolean[] = [];
    later.offline.subscribe((o) => flips.push(o));
    // As the views do: read again whenever the server is back.
    let seen = 0;
    later.resynced.subscribe((n) => {
      if (n !== seen) void read(later);
      seen = n;
    });
    calls = [];
    intercept = async (_p, _m, go) => {
      await pause(60);
      return go();
    };
    const shown: (true | undefined)[] = [];
    await later.trip(T, (l) => shown.push(l.cached));
    expect(shown).toEqual([true, undefined]);
    await pause(200);
    expect(calls).toHaveLength(1);
    expect(flips).toEqual([false]);
  });

  it("a server that never answers ends as offline, with the copy shown once", async () => {
    const { sync, storage } = open();
    await read(sync);
    const { sync: later } = open(storage);
    intercept = async () => {
      await pause(60);
      throw new TypeError("gave up");
    };
    const show = vi.fn();
    await later.trip(T, show);
    expect(show).toHaveBeenCalledTimes(1);
    expect(get(later.offline)).toBe(true);
  });

  it("an answer that comes while the copy is being read is the only one shown", async () => {
    const { sync, storage } = open();
    await read(sync);
    const { sync: later } = open(storage);
    const getCache = storage.getCache.bind(storage);
    storage.getCache = async <V>(key: string) => {
      await pause(120);
      return getCache<V>(key);
    };
    intercept = async (_p, _m, go) => {
      await pause(60);
      return go();
    };
    const show = vi.fn();
    await later.trip(T, show);
    await pause(120);
    expect(show.mock.calls.map(([l]) => l.cached)).toEqual([undefined]);
    expect(get(later.offline)).toBe(false);
  });

  it("does not wait for the cache to be written", async () => {
    const { sync, storage } = open();
    storage.putCache = () => new Promise(() => {});
    expect((await read(sync)).value.id).toBe(T);
  });

  it("an older answer does not replace a newer cached copy", async () => {
    const { sync, storage } = open();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    intercept = async (_p, _m, go) => {
      const res = await go();
      await held;
      return res;
    };
    const slow = read(sync);
    await pause(5);
    intercept = null;
    const day = server().days[0]!;
    await api.setDayStops(T, day.id, day.stops.map((s) => s.id).reverse());
    await sync.freshTrip(T, () => {});
    release();
    await slow;
    expect((await storage.getCache<Loaded<TripDoc>>(`trip:${T}`))!.value.days).toEqual(server().days);
  });

  it("a failed read is asked for again at the next wake, once, until it goes well", async () => {
    const { sync } = open();
    await sync.start();
    let broken = true;
    intercept = async (path, _m, go) => (broken && path.endsWith(T) ? new Response("{}", { status: 500 }) : go());
    // As the trip page does.
    let seen = get(sync.resynced);
    sync.resynced.subscribe((n) => {
      if (n !== seen) void read(sync).catch(() => {});
      seen = n;
    });
    await expect(read(sync)).rejects.toMatchObject({ status: 500 });
    expect(sync.missed).toBe(true);
    calls = [];
    for (const times of [1, 2]) {
      await sync.wake();
      await settled(sync);
      expect(calls.filter((c) => c.endsWith(T))).toHaveLength(times);
    }
    broken = false;
    await sync.wake();
    await settled(sync);
    expect(sync.missed).toBe(false);
    await sync.wake();
    expect(calls.filter((c) => c.endsWith(T))).toHaveLength(3);
  });

  it("a missing trip is not asked for again, nor a failure older than a good answer", async () => {
    const { sync } = open();
    await sync.start();
    await expect(read(sync, "gone")).rejects.toMatchObject({ status: 404 });
    expect(sync.missed).toBe(false);
    let fail!: () => void;
    intercept = () => new Promise((_r, reject) => (fail = () => reject(new TypeError("Failed to fetch"))));
    const slow = sync.freshTrip(T, () => {}).catch(() => {});
    await pause(5);
    intercept = null;
    await read(sync);
    fail();
    await slow;
    expect(sync.missed).toBe(false);
  });

  it("fails when there is nothing cached", async () => {
    net = "down";
    const { sync } = open();
    await expect(read(sync)).rejects.toMatchObject({ status: 0 });
  });

  it("a 401 is not offline: no cached data", async () => {
    const { sync, storage } = open();
    await read(sync);
    login = "stranger";
    const { sync: later } = open(storage);
    await expect(read(later)).rejects.toMatchObject({ status: 401 });
    expect(get(later.offline)).toBe(false);
  });

  it("forgets a trip that no longer exists", async () => {
    const { sync, storage } = open();
    await storage.putCache("trip:gone", { value: {}, savedAt: "x" });
    await expect(read(sync, "gone")).rejects.toBeInstanceOf(ApiError);
    expect(await storage.getCache("trip:gone")).toBeUndefined();
  });

  it("an answer that predates a check sent meanwhile does not undo it", async () => {
    const { sync } = open();
    await sync.start();
    const stop = stops()[0]!;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    intercept = async (path, method, go) => {
      const res = await go();
      if (method === "GET" && path.endsWith(T)) await held;
      return res;
    };
    const slow = read(sync);
    await new Promise((r) => setTimeout(r, 5));
    await sync.toggleCheck(T, stop, true);
    await settled(sync);
    release();
    expect((await slow).value.checks.map((c) => c.stopId)).toEqual([stop.id]);
  });
});

describe("queue", () => {
  it("check on, off and on again offline, plus a note: the server gets the final state when it is back", async () => {
    const { sync, storage } = open();
    await sync.start();
    const { value: doc } = await read(sync);
    const [a, b] = stops();
    net = "down";
    await sync.toggleCheck(T, a!, true);
    await sync.toggleCheck(T, a!, false);
    await sync.toggleCheck(T, a!, true);
    await sync.toggleCheck(T, b!, true);
    await sync.toggleCheck(T, b!, false);
    await sync.addNote(T, a!, "Scritta offline");
    await settled(sync);
    expect(server().checks).toEqual([]);
    expect(get(sync.offline)).toBe(true);
    // One pending check per stop; the screen already shows the result.
    expect(get(sync.entries)).toHaveLength(3);
    const shown = applyEntries(doc, get(sync.entries));
    expect(shown.checks.map((c) => c.stopId)).toEqual([a!.id]);
    expect(shown.notes.map((n) => n.body)).toEqual(["Scritta offline"]);

    // The app is closed and opened again, still offline, then the server comes back.
    const { sync: later } = open(storage);
    await later.start();
    expect(get(later.entries)).toHaveLength(3);
    const resynced = get(later.resynced);
    net = "up";
    await later.wake();
    await settled(later);
    expect(get(later.offline)).toBe(false);
    expect(get(later.resynced)).toBeGreaterThan(resynced);
    expect(get(later.entries)).toEqual([]);
    expect(get(later.stalled)).toBe(false);
    expect(server().checks).toEqual(shown.checks);
    expect(server().notes).toEqual(shown.notes);
    // The other person sees it.
    login = "francesca";
    expect((await api.trip(T)).checks).toEqual([{ stopId: a!.id, doneAt: expect.any(String), doneBy: "antonio" }]);
  });

  it("a note whose answer was lost is not duplicated by the retry", async () => {
    const { sync } = open();
    await sync.start();
    let lose = true;
    intercept = async (_path, method, go) => {
      const res = await go();
      if (method === "POST" && lose) {
        lose = false;
        throw new TypeError("connection lost");
      }
      return res;
    };
    await sync.addNote(T, stops()[0]!, "Una volta sola");
    await settled(sync);
    await sync.wake();
    await settled(sync);
    expect(calls.filter((c) => c.startsWith("POST"))).toHaveLength(2);
    expect(server().notes).toHaveLength(1);
    expect(get(sync.entries)).toEqual([]);
  });

  it("a refused entry does not block the others and is reported until dismissed", async () => {
    const { sync, storage } = open();
    await sync.start();
    const stop = stops()[0]!;
    net = "down";
    await sync.addNote(T, { id: "cancellata", title: "Tappa sparita" }, "Testo da non perdere");
    await sync.toggleCheck(T, stop, true);
    net = "up";
    await sync.wake();
    await settled(sync);
    expect(server().checks).toHaveLength(1);
    const left = get(sync.entries);
    expect(left).toMatchObject([{ kind: "note", body: "Testo da non perdere", refused: "Tappa non trovata" }]);
    expect(get(sync.stalled)).toBe(false);
    // Not sent again, still there after a restart, gone once dismissed.
    calls = [];
    await sync.flush();
    expect(calls).toEqual([]);
    const { sync: later } = open(storage);
    await later.start();
    expect(get(later.entries)).toHaveLength(1);
    await later.dismiss(left[0]!);
    expect(get(later.entries)).toEqual([]);
  });

  it("a server error on one entry leaves it queued and goes on", async () => {
    const { sync } = open();
    await sync.start();
    const [a, b] = stops();
    let broken = true;
    intercept = async (path, _m, go) =>
      broken && path.endsWith(`/checks/${a!.id}`) ? new Response(JSON.stringify({ error: "Errore interno" }), { status: 500 }) : go();
    await sync.toggleCheck(T, a!, true);
    await sync.toggleCheck(T, b!, true);
    await settled(sync);
    expect(server().checks.map((c) => c.stopId)).toEqual([b!.id]);
    expect(get(sync.stalled)).toBe(true);
    broken = false;
    await sync.wake();
    await settled(sync);
    expect(server().checks).toHaveLength(2);
  });

  it("entries are never sent as another person, and wait for their author", async () => {
    const { sync, storage } = open();
    await sync.start();
    net = "down";
    await sync.addNote(T, stops()[0]!, "Di Antonio");
    net = "up";
    login = "francesca";
    const { sync: hers } = open(storage);
    await hers.start();
    await settled(hers);
    expect(server().notes).toEqual([]);
    expect(get(hers.entries)).toEqual([]);
    await hers.toggleCheck(T, stops()[0]!, true);
    await settled(hers);
    expect(server().checks[0]!.doneBy).toBe("francesca");
    login = "antonio";
    const { sync: his } = open(storage);
    await his.start();
    await settled(his);
    expect(server().notes).toMatchObject([{ author: "antonio", body: "Di Antonio" }]);
  });

  it("the login changes while the app is open: what comes next belongs to the new person", async () => {
    const { sync } = open();
    await sync.start();
    const [a, b] = stops();
    login = "francesca"; // nothing told the app: it asks at every entry
    await sync.addNote(T, a!, "Scritta da Francesca");
    await settled(sync);
    expect(server().notes).toMatchObject([{ author: "francesca", body: "Scritta da Francesca" }]);
    expect(get(sync.user)).toEqual({ id: "francesca", name: "francesca" });
    login = "antonio";
    await sync.toggleCheck(T, b!, true);
    await settled(sync);
    expect(server().checks).toMatchObject([{ stopId: b!.id, doneBy: "antonio" }]);
    expect(get(sync.entries)).toEqual([]);
    login = "francesca";
    await sync.wake(); // with nothing to send
    expect(get(sync.user)!.id).toBe("francesca");
  });

  it("shows an entry at once, before the server says who is using the app", async () => {
    const { sync } = open();
    await sync.start();
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    intercept = async (path, _m, go) => {
      if (path === "/api/me") await held;
      return go();
    };
    login = "francesca";
    await sync.addNote(T, stops()[0]!, "Subito");
    expect(get(sync.entries)).toMatchObject([{ body: "Subito" }]);
    expect(server().notes).toEqual([]);
    release();
    await settled(sync);
    await settled(sync);
    expect(server().notes).toMatchObject([{ author: "francesca" }]);
    expect(get(sync.others)).toEqual([]);
  });

  describe("written offline, then the server answers to another login", () => {
    async function ambiguous() {
      const { sync, storage } = open();
      await sync.start();
      net = "down";
      await sync.addNote(T, stops()[0]!, "Di chi?");
      await sync.toggleCheck(T, stops()[0]!, true);
      await settled(sync);
      net = "up";
      login = "francesca";
      await sync.wake();
      await settled(sync);
      expect(server().notes).toEqual([]);
      expect(server().checks).toEqual([]);
      expect(get(sync.others)).toMatchObject([
        { body: "Di chi?", unconfirmed: true, userName: "antonio" },
        { kind: "check", unconfirmed: true },
      ]);
      expect(get(sync.stalled)).toBe(false);
      return { sync, storage };
    }
    it("claimed by the person in front of the screen, it goes as theirs", async () => {
      const { sync } = await ambiguous();
      for (const e of get(sync.others)) await sync.claim(e);
      await settled(sync);
      expect(server().notes).toMatchObject([{ author: "francesca", body: "Di chi?" }]);
      expect(server().checks).toMatchObject([{ doneBy: "francesca" }]);
      expect(get(sync.others)).toEqual([]);
    });
    it("left to the other person, it waits for their login and asks no more", async () => {
      const { sync, storage } = await ambiguous();
      for (const e of get(sync.others)) await sync.leave(e);
      await settled(sync);
      expect(server().notes).toEqual([]);
      expect(get(sync.others).map((e) => e.unconfirmed)).toEqual([undefined, undefined]);
      login = "antonio";
      const { sync: his } = open(storage);
      await his.start();
      await settled(his);
      expect(server().notes).toMatchObject([{ author: "antonio", body: "Di chi?" }]);
      expect(server().checks).toMatchObject([{ doneBy: "antonio" }]);
    });
  });

  it("with the login refused the entry stays on the screen and is not sent", async () => {
    const { sync } = open();
    await sync.start();
    login = "stranger";
    await sync.addNote(T, stops()[0]!, "In attesa");
    await settled(sync);
    expect(calls.some((c) => c.startsWith("POST"))).toBe(false);
    expect(get(sync.entries)).toMatchObject([{ body: "In attesa" }]);
    expect(get(sync.stalled)).toBe(true);
  });

  it("an entry whose author was confirmed is not asked about later", async () => {
    const { sync } = open();
    await sync.start();
    intercept = async (_p, method, go) => (method === "POST" ? new Response("{}", { status: 500 }) : go());
    await sync.addNote(T, stops()[0]!, "Di Antonio");
    await settled(sync);
    login = "francesca";
    await sync.wake();
    await settled(sync);
    expect(get(sync.others)).toMatchObject([{ body: "Di Antonio", userId: "antonio" }]);
    expect(get(sync.others)[0]!.unconfirmed).toBeUndefined();
  });

  it("a refused entry of the other login is still shown", async () => {
    const { sync } = open();
    await sync.start();
    await sync.addNote(T, { id: "cancellata", title: "Tappa sparita" }, "Testo di Antonio");
    await settled(sync);
    login = "francesca";
    await sync.wake();
    expect(get(sync.entries)).toEqual([]);
    expect(get(sync.others)).toMatchObject([{ body: "Testo di Antonio", refused: "Tappa non trovata" }]);
  });

  it("a toggle made while the previous one is being sent wins", async () => {
    const { sync } = open();
    await sync.start();
    const stop = stops()[0]!;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    intercept = async (_p, method, go) => {
      if (method === "PUT") await held;
      return go();
    };
    await sync.toggleCheck(T, stop, true);
    await new Promise((r) => setTimeout(r, 5));
    await sync.toggleCheck(T, stop, false);
    release();
    await settled(sync);
    expect(calls.filter((c) => c.startsWith("PUT"))).toHaveLength(2);
    expect(server().checks).toEqual([]);
    expect(get(sync.entries)).toEqual([]);
  });

  it("a toggle comes after the check it changes, even with a slow clock", async () => {
    const { sync } = open();
    await sync.start();
    const stop = stops()[0]!;
    const doneAt = new Date().toISOString();
    await api.setCheck(T, stop.id, true, doneAt);
    await sync.toggleCheck(T, stop, false, doneAt);
    await settled(sync);
    expect(server().checks).toEqual([]);
  });

  it("a check the server ignores as older makes the views read the stored state", async () => {
    const { sync } = open();
    await sync.start();
    const stop = stops()[0]!;
    login = "francesca";
    await api.setCheck(T, stop.id, true, new Date().toISOString()); // not on this screen yet
    login = "antonio";
    const arrived = vi.fn();
    sync.onSent(arrived);
    const before = get(sync.resynced);
    await sync.toggleCheck(T, stop, false); // this device's clock is an hour behind
    await settled(sync);
    expect(get(sync.entries)).toEqual([]);
    expect(arrived).not.toHaveBeenCalled();
    expect(get(sync.resynced)).toBe(before + 1);
    expect((await read(sync)).value.checks).toMatchObject([{ doneBy: "francesca" }]);
  });

  it("tells views which entries arrived and keeps the cached copy in step", async () => {
    const { sync, storage } = open();
    await sync.start();
    await read(sync);
    const arrived: string[] = [];
    sync.onSent((entries) => arrived.push(...entries.map((e) => e.kind)));
    await sync.toggleCheck(T, stops()[0]!, true);
    await settled(sync);
    expect(arrived).toEqual(["check"]);
    expect((await storage.getCache<{ value: TripDoc }>(`trip:${T}`))!.value.checks).toHaveLength(1);
  });

  it("an entry that vanishes from the storage is not taken for sent: the page asks the server", async () => {
    const { sync, storage } = open();
    await sync.start();
    net = "down";
    await sync.addNote(T, stops()[0]!, "Persa");
    const arrived = vi.fn();
    sync.onSent(arrived);
    const [entry] = await storage.entries();
    await storage.settleEntry(entry!.key, entry!.rev, null); // another tab, or the browser cleaning up
    net = "up";
    const before = get(sync.resynced);
    await sync.wake();
    await settled(sync);
    expect(arrived).not.toHaveBeenCalled();
    expect(get(sync.resynced)).toBeGreaterThan(before);
  });

  it("a failing cache does not touch the queue", async () => {
    const disk = Object.assign(new MemoryStorage(), { reconnect() {}, async dropUpTo() {}, putCache: () => Promise.reject(new Error("QuotaExceededError")) });
    const { sync } = open(browserStorage({ idb: disk, onVolatile: () => {}, timeoutMs: 10 }));
    await sync.start();
    intercept = async (_p, method, go) => (method === "POST" ? new Response("{}", { status: 500 }) : go());
    await sync.addNote(T, stops()[0]!, "Resta");
    const arrived = vi.fn();
    sync.onSent(arrived);
    await read(sync);
    await sync.wake();
    await settled(sync);
    expect(get(sync.entries)).toHaveLength(1);
    expect(await disk.entries()).toHaveLength(1);
    expect(get(sync.stalled)).toBe(true);
    expect(arrived).not.toHaveBeenCalled();
  });

  it("without knowing who the user is nothing is queued", async () => {
    net = "down";
    const { sync } = open();
    await sync.start();
    await expect(sync.addNote(T, { id: "x", title: "X" }, "ciao")).rejects.toThrow(/Non so ancora chi sei/);
  });
});
