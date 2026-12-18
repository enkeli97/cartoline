import { mount, unmount } from "svelte";
import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../src/web/App.svelte";
import { watchUpdates } from "../../../src/web/lib/app-update.js";
import { startOffline, sync, volatile } from "../../../src/web/lib/offline.js";

// The whole app with its real offline layer. jsdom has no IndexedDB, so the queue is memory-only.

const day = { id: "d1", date: "2026-01-01", title: "Giorno d1", kicker: "", intro: "", gmapsUrl: null, stops: [] };
const trip = {
  id: "t1", slug: "t1", title: "Prova", destination: "Prova", startDate: "2026-01-01", endDate: "2026-01-03", status: "planned",
  homeBase: null, theme: { primary: "#224466", accent: "#cc8800" }, guide: [], bookings: [], checks: [], notes: [], days: [day],
};
type Answer = () => Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const down: Answer = () => Promise.reject(new TypeError("Failed to fetch"));

/** Answers that differ from the healthy server, by path. */
let odd: Map<string, Answer>;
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

startOffline();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  odd = new Map();
  vi.stubGlobal("fetch", async (input: unknown) => {
    const path = String(input);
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
