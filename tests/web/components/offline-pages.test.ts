import { mount, unmount } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OfflineBar from "../../../src/web/components/OfflineBar.svelte";
import App from "../../../src/web/App.svelte";
import { holdReload, watchUpdates } from "../../../src/web/lib/app-update.js";
import { startOffline, sync, volatile } from "../../../src/web/lib/offline.js";
import type { OutboxEntry } from "../../../src/web/lib/outbox.js";

// The whole app with its real offline layer. jsdom has no IndexedDB, so the queue is memory-only.

const stop = (id: string) => ({
  id, title: `Tappa ${id}`, startTime: null, endTime: null, timeLabel: null, lat: null, lng: null,
  badge: null, badgeType: null, summary: null, wiki: null, commons: null, places: [],
});
const day = { id: "d1", date: "2026-01-01", title: "Giorno d1", kicker: "", intro: "", gmapsUrl: null, stops: ["a", "b"].map(stop) };
const trip = {
  id: "t1", slug: "t1", title: "Prova", destination: "Prova", startDate: "2026-01-01", endDate: "2026-01-03", status: "planned",
  homeBase: null, theme: { primary: "#224466", accent: "#cc8800" }, guide: [], bookings: [], checks: [], notes: [], days: [day],
};
type Answer = () => Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const down: Answer = () => Promise.reject(new TypeError("Failed to fetch"));

/** Answers that differ from the healthy server, by path. */
let odd: Map<string, Answer>;
let calls: string[];
let app: Record<string, unknown>;
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const bar = () => $(".offline-bar")?.textContent ?? "";
const settle = () => vi.advanceTimersByTimeAsync(50);

async function open(hash: string, ready: string) {
  location.hash = hash;
  app = mount(App, { target: document.body });
  await settle();
  if (ready) expect($(ready)).toBeTruthy();
}

// The retry timer is started once for the page: its function is kept to be called by hand.
const intervals = vi.spyOn(globalThis, "setInterval");
startOffline();
const [retryTick, retryMs] = intervals.mock.calls.at(-1)! as [() => void, number];
intervals.mockRestore();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  odd = new Map();
  calls = [];
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal("fetch", async (input: unknown) => {
    const path = String(input);
    calls.push(path);
    const answer = odd.get(path) ?? odd.get("*");
    if (answer) return answer();
    if (path === "/api/me") return json({ id: "antonio", name: "Antonio" });
    if (path === "/api/trips/t1") return json(trip);
    if (path === "/api/trips") return json([trip]);
    if (path.endsWith("/notes")) return json({});
    if (path.endsWith("/restore")) return json({});
    if (path.endsWith("/revisions")) return json([{ id: 2, createdAt: "2026-01-01T10:00:00Z", actor: "antonio", summary: "Dopo" }, { id: 1, createdAt: "2026-01-01T09:00:00Z", actor: "antonio", summary: "Prima" }]);
    return json([]);
  });
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: /min-width: (1024|900)px/.test(media), addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("scrollTo", () => {});
  await sync.wake(); // now there is a server that says who is using the app
});
afterEach(async () => {
  odd.clear();
  await sync.wake();
  await settle();
  await unmount(app);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

async function waitingVersion() {
  const waiting = { postMessage: vi.fn() };
  const reg = Object.assign(new EventTarget(), { active: {}, waiting: null as typeof waiting | null, installing: null, update: async () => {} });
  const sw = Object.assign(new EventTarget(), { controller: {}, register: async () => reg });
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  await watchUpdates(sw as unknown as ServiceWorkerContainer, doc as unknown as Document, () => {});
  const worker = Object.assign(new EventTarget(), { state: "installed" });
  reg.installing = worker as never;
  reg.dispatchEvent(new Event("updatefound"));
  reg.waiting = waiting;
  worker.dispatchEvent(new Event("statechange"));
  await settle();
  return {
    applied: () => waiting.postMessage.mock.calls.length > 0,
    lockPhone: () => {
      doc.visibilityState = "hidden";
      doc.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

describe("an update with a queue that lives only in memory", () => {
  it("waits until the note is sent, and the button says why", async () => {
    await open("#/trip/t1/info", ".trip-content");
    const update = await waitingVersion();
    odd.set("*", down);
    await sync.addNote("t1", { id: "s", title: "Torre" }, "Da non perdere");
    await settle();
    expect(get(volatile)).toBe(true);
    update.lockPhone();
    expect(update.applied()).toBe(false);
    $(".update-bar button")!.click();
    await settle();
    expect(update.applied()).toBe(false);
    expect($(".update-bar")!.textContent).toContain("Aggiornando ora perderesti modifiche non ancora inviate.");
    odd.clear();
    await sync.wake();
    await settle();
    expect(get(sync.entries)).toEqual([]);
    expect($(".update-bar")!.textContent).toContain("È pronta una nuova versione.");
    update.lockPhone();
    expect(update.applied()).toBe(true);
  });

  it("waits while a restore is under way, even if its page is gone", async () => {
    await open("#/trip/t1/history-log", ".history");
    const update = await waitingVersion();
    let finish!: () => void;
    odd.set("/api/trips/t1/revisions/2/restore", () => new Promise((r) => (finish = () => r(json({})))));
    [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === "Ripristina")!.click();
    await settle();
    $(".btn-danger")!.click();
    await settle();
    expect(finish).toBeTypeOf("function");
    location.hash = "#/";
    await settle();
    update.lockPhone();
    expect(update.applied()).toBe(false);
    finish();
    await settle();
    update.lockPhone();
    expect(update.applied()).toBe(true);
  });
});

it("an update waits while a check is being stored", async () => {
  await open("#/trip/t1/day:d1", ".stop-card");
  const update = await waitingVersion();
  let stored!: () => void;
  vi.spyOn(sync, "toggleCheck").mockReturnValue(new Promise((r) => (stored = r)));
  $('[data-stop-id="a"] .stop-check')!.click();
  await settle();
  update.lockPhone();
  expect(update.applied()).toBe(false);
  stored();
  await settle();
  update.lockPhone();
  expect(update.applied()).toBe(true);
});

it("the update bar explains a refusal only while its reason lasts", async () => {
  await open("#/trip/t1/info", ".trip-content");
  await waitingVersion();
  const release = holdReload();
  $(".update-bar button")!.click();
  await settle();
  expect($(".update-bar")!.textContent).toContain("Prima salva o chiudi");
  release();
  await settle();
  const again = holdReload(); // something else, with no tap on the button
  await settle();
  expect($(".update-bar")!.textContent).toContain("È pronta una nuova versione.");
  again();
});

describe("a refused note in the offline bar", () => {
  const refused: OutboxEntry = {
    kind: "note", key: "n", rev: "n", userId: "antonio", userName: "Antonio", tripId: "t1", stopId: "a", title: "Torre",
    at: "2026-01-01T10:00:00.000Z", noteId: "n", body: "Testo di Antonio", refused: "Tappa non trovata",
  };
  const show = async () => {
    app = mount(OfflineBar, { target: document.body, props: { savedAt: "", waiting: false, failed: false } });
    await settle();
    return [...document.querySelectorAll(".refused button")].map((b) => b.textContent);
  };
  afterEach(() => {
    sync.entries.set([]);
    sync.others.set([]);
  });
  it("can be dismissed by its author", async () => {
    sync.entries.set([refused]);
    expect(await show()).toEqual(["Ho capito"]);
  });
  describe("seen by the other person", () => {
    beforeEach(() => sync.user.set({ id: "francesca", name: "Francesca" }));
    afterEach(() => sync.user.set({ id: "antonio", name: "Antonio" }));
    it("is removed only after a confirmation that says whose text is lost", async () => {
      const dismiss = vi.spyOn(sync, "dismiss").mockResolvedValue();
      sync.others.set([refused]);
      expect(await show()).toEqual(["Elimina"]);
      expect($(".refused")!.textContent).toContain("Nota di Antonio non salvata");
      expect($(".refused")!.textContent).toContain("Testo di Antonio");
      $(".refused button")!.click();
      await settle();
      expect($("[role=alertdialog]")!.textContent).toContain("Eliminare la nota di Antonio per «Torre»? Il testo andrà perso per sempre.");
      $("[role=alertdialog] .btn-ghost")!.click();
      await settle();
      expect($("[role=alertdialog]")).toBeNull();
      expect(dismiss).not.toHaveBeenCalled();
      $(".refused button")!.click();
      await settle();
      $("[role=alertdialog] .btn-danger")!.click();
      await settle();
      expect(dismiss).toHaveBeenCalledWith(refused);
      expect($("[role=alertdialog]")).toBeNull();
    });
    it("a refused check has no text to lose: no question", async () => {
      const dismiss = vi.spyOn(sync, "dismiss").mockResolvedValue();
      const { body: _b, noteId: _n, ...base } = refused as Extract<OutboxEntry, { kind: "note" }>;
      const check: OutboxEntry = { ...base, kind: "check", stopId: "a", done: true };
      sync.others.set([check]);
      expect(await show()).toEqual(["Ho capito"]);
      $(".refused button")!.click();
      expect(dismiss).toHaveBeenCalledWith(check);
    });
  });
});

describe("a read that fails while the server answers other requests", () => {
  const FAILED = "aggiornamento non riuscito — dati del";
  const error500: Answer = () => json({ error: "Errore interno" }, 500);
  /** The request hangs; `fail` ends it after a later request was answered, as a timeout would. */
  function hanging(path: string) {
    let fail!: () => void;
    odd.set(path, () => new Promise((_r, reject) => (fail = () => reject(new TypeError("Failed to fetch")))));
    return async () => {
      await sync.wake();
      fail();
      await settle();
    };
  }
  const tick = async () => {
    retryTick();
    await settle();
  };
  const reads = (path: string) => calls.filter((c) => c === path).length;

  for (const [name, hash, path, ready] of [
    ["the trip", "#/trip/t1/info", "/api/trips/t1", ".trip-content"],
    ["the home page", "#/", "/api/trips", ".home"],
  ] as const) {
    it(`${name}: keeps the saved copy with the notice, then refreshes by itself`, async () => {
      await open(hash, ready);
      await unmount(app);
      const fail = hanging(path);
      await open(hash, "");
      await vi.advanceTimersByTimeAsync(4000);
      await fail();
      expect(get(sync.offline)).toBe(false);
      expect(bar()).toContain(FAILED);

      odd.set(path, error500);
      calls = [];
      expect(retryMs).toBe(30_000);
      await tick();
      expect(reads(path)).toBe(1);
      expect(bar()).toContain(FAILED);
      await vi.advanceTimersByTimeAsync(20_000);
      expect(reads(path)).toBe(1); // only the timer asks again

      odd.clear();
      await tick();
      expect(reads(path)).toBe(2);
      expect(bar()).toBe("");
      await tick();
      expect(reads(path)).toBe(2);
    });
  }

  it("with nothing saved the error stays on screen while it is asked again, then the trip opens", async () => {
    odd.set("/api/trips/t2", error500);
    await open("#/trip/t2/info", ".trip-error");
    const button = $(".trip-error .btn-primary");
    odd.set("/api/trips/t2", () => new Promise((r) => setTimeout(() => r(json({ ...trip, id: "t2" })), 1000)));
    await tick();
    expect($(".trip-error .btn-primary")).toBe(button);
    await vi.advanceTimersByTimeAsync(1000);
    expect($(".trip-error")).toBeNull();
    expect($(".trip-content")).toBeTruthy();
  });

  it("old data after a reconnection carries the notice too", async () => {
    await open("#/trip/t1/info", ".trip-content");
    expect(bar()).toBe("");
    odd.set("/api/trips/t1", error500);
    sync.reachable(false);
    await settle();
    sync.reachable(true);
    await settle();
    expect(bar()).toContain(FAILED);
    odd.clear();
    document.dispatchEvent(new Event("visibilitychange")); // back to the foreground
    await settle();
    expect(bar()).toBe("");
  });

  it("the retry keeps the note being typed and the reorder under way", async () => {
    await open("#/trip/t1/day:d1", ".stop-card");
    odd.set("/api/trips/t1", error500);
    sync.reachable(false);
    await settle();
    sync.reachable(true);
    await settle();
    expect(sync.missed).toBe(true);

    $('[data-stop-id="a"] .stop-open')!.click();
    await settle();
    const field = $(".notes-add textarea") as HTMLTextAreaElement;
    field.value = "A metà";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await tick();
    expect(($(".notes-add textarea") as HTMLTextAreaElement).value).toBe("A metà");
    odd.clear();
    await tick();
    expect(bar()).toBe("");
    expect($(".notes-add textarea")).toBe(field);
    expect(field.value).toBe("A metà");
    field.value = "";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();

    odd.set("/api/trips/t1", error500);
    sync.reachable(false);
    await settle();
    sync.reachable(true);
    await settle();
    $(".day-btn[aria-pressed]")!.click();
    await settle();
    expect($(".reorder-list")).toBeTruthy();
    await tick();
    odd.clear();
    await tick();
    expect(bar()).toBe("");
    expect($(".reorder-list")).toBeTruthy();
  });
});

it("a refused login does not take the page, and the note being typed, away", async () => {
  await open("#/trip/t1/day:d1", ".stop-card");
  odd.set("/api/trips/t1", () => json({ error: "Errore interno" }, 500));
  sync.reachable(false);
  await settle();
  sync.reachable(true);
  await settle();
  $('[data-stop-id="a"] .stop-open')!.click();
  await settle();
  const field = $(".notes-add textarea") as HTMLTextAreaElement;
  field.value = "A metà";
  field.dispatchEvent(new Event("input", { bubbles: true }));
  odd.set("*", () => json({ error: "Accesso negato" }, 401));
  odd.delete("/api/trips/t1");
  retryTick();
  await settle();
  expect($(".notes-add textarea")).toBe(field);
  expect(sync.missed).toBe(true);
  odd.clear();
  retryTick();
  await settle();
  expect(sync.missed).toBe(false);
  expect(bar()).toBe("");
  expect(field.value).toBe("A metà");
  expect($(".notes-add textarea")).toBe(field);
});

describe("overlapping reads of the trip list", () => {
  const list = (title: string) => json([{ ...trip, title }]);
  /** The first read hangs, a second one starts; returns how to answer the first. */
  async function two(second: Answer) {
    let first!: (r: Response) => void;
    odd.set("/api/trips", () => new Promise((r) => (first = r)));
    await open("#/", ".home");
    odd.set("/api/trips", second);
    sync.reachable(false);
    await settle();
    sync.reachable(true);
    await settle();
    return async (r: Response) => {
      first(r);
      await settle();
    };
  }
  it("an older answer does not replace a newer one", async () => {
    const answerFirst = await two(() => list("Nuovo"));
    expect($(".home")!.textContent).toContain("Nuovo");
    await answerFirst(list("Vecchio"));
    expect($(".home")!.textContent).toContain("Nuovo");
    expect($(".home")!.textContent).not.toContain("Vecchio");
  });
  it("good data takes the notice away, even if a later read had failed", async () => {
    const answerFirst = await two(() => json({ error: "Errore interno" }, 500));
    await answerFirst(list("Arrivato"));
    expect($(".home")!.textContent).toContain("Arrivato");
    expect(bar()).toBe("");
  });
});

describe("a slow server that then fails", () => {
  for (const [name, hash, path, ready] of [
    ["the trip", "#/trip/t1/info", "/api/trips/t1", ".trip-content"],
    ["the home page", "#/", "/api/trips", ".home"],
  ] as const) {
    it(`${name}: the saved copy stays and the page says that the refresh failed`, async () => {
      await open(hash, ready);
      await unmount(app);
      let fail!: () => void;
      odd.set(path, () => new Promise((r) => (fail = () => r(json({ error: "Errore interno" }, 500)))));
      await open(hash, "");
      await vi.advanceTimersByTimeAsync(4000);
      expect(bar()).toContain("il server tarda a rispondere — dati del");
      fail();
      await settle();
      expect(bar()).toContain("aggiornamento non riuscito — dati del");
      expect($(".state-box[role=alert]")).toBeNull();
    });
  }
});
