import { mount, unmount } from "svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../../../src/web/App.svelte";

// The whole app is mounted: the bugs covered here come from the props TripShell hands to DayView,
// which stay live (and point at the next page) after the view is gone.

type Stop = Record<string, unknown> & { id: string; title: string };
type Put = { method: string; url: string; stopIds: string[]; ok: () => void; fail: (applied?: boolean) => void };

const stop = (id: string): Stop => ({
  id, title: `Tappa ${id}`, startTime: null, endTime: null, timeLabel: null, lat: null, lng: null,
  badge: null, badgeType: null, summary: null, wiki: null, commons: null, places: [],
});
const day = (id: string, date: string, stops: Stop[]) => ({ id, date, title: `Giorno ${id}`, kicker: "", intro: "", gmapsUrl: null, stops });

let server: { days: ReturnType<typeof day>[] };
let puts: Put[];
let gets: number;
let getFails: boolean;
let app: Record<string, unknown>;

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const $ = (sel: string) => document.querySelector<HTMLElement>(sel);
const ids = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)].map((e) => e.dataset.stopId).join();
const settle = () => new Promise((r) => setTimeout(r, 30));
const toast = () => $(".toast")?.textContent?.trim() ?? "";
const NETWORK = "Errore di rete, riprova";

function applyPut(url: string, stopIds: string[]) {
  const target = server.days.find((d) => url.includes(`/days/${d.id}/`))!;
  const all = new Map(server.days.flatMap((d) => d.stops).map((s) => [s.id, s]));
  for (const d of server.days) d.stops = d === target ? stopIds.map((id) => all.get(id)!) : d.stops.filter((s) => !stopIds.includes(s.id));
}

async function fakeFetch(input: unknown, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (init?.method && init.method !== "GET") {
    const method = init.method;
    const { stopIds = [] } = JSON.parse(String(init.body)) as { stopIds?: string[] };
    return new Promise((resolve, reject) => {
      let settled = false;
      puts.push({
        method,
        url,
        stopIds,
        ok: () => {
          if (settled) return;
          settled = true;
          if (method === "PUT") applyPut(url, stopIds);
          resolve(json({}));
        },
        fail: (applied = false) => {
          settled = true;
          if (applied) applyPut(url, stopIds);
          reject(new TypeError("Failed to fetch"));
        },
      });
    });
  }
  if (url.endsWith("/api/trips/t1")) {
    gets++;
    if (getFails) throw new TypeError("Failed to fetch");
    return json({
      id: "t1", slug: "t1", title: "Prova", destination: "Prova", startDate: "2026-01-01", endDate: "2026-01-03", status: "planned",
      homeBase: null, theme: { primary: "#224466", accent: "#cc8800" }, guide: [], bookings: [], checks: [], notes: [], ...structuredClone(server),
    });
  }
  if (url.endsWith("/api/trips/t2")) {
    return json({
      id: "t2", slug: "t2", title: "Altro", destination: "Altro", startDate: "2026-02-01", endDate: "2026-02-01", status: "planned",
      homeBase: null, theme: { primary: "#224466", accent: "#cc8800" }, guide: [], bookings: [], checks: [], notes: [], days: [day("z1", "2026-02-01", [stop("z")])],
    });
  }
  if (url.endsWith("/api/me")) return json({ id: "antonio", name: "Antonio" });
  if (url.startsWith("/api/")) return json([]);
  throw new TypeError("offline");
}

async function goTo(section: string) {
  location.hash = `#/trip/t1/${section}`;
  await vi.waitFor(() => expect($(".day-view h2")?.textContent ?? "").toBe(section.startsWith("day:") ? `Giorno ${section.slice(4)}` : ""));
  await settle();
}
async function key(k: string) {
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
  await settle();
}
const toggle = async () => {
  $(".day-btn[aria-pressed]")!.click();
  await settle();
};
/** Picks up the first row and moves it down `steps` places; every step asks for a save. */
async function moveFirst(steps: number) {
  await toggle();
  $(".drag-handle")!.focus();
  await key(" ");
  for (let i = 0; i < steps; i++) await key("ArrowDown");
}

const rejections: unknown[] = [];
const onRejection = (e: unknown) => rejections.push(e);

beforeEach(async () => {
  process.on("unhandledRejection", onRejection);
  rejections.length = 0;
  server = { days: [day("d1", "2026-01-01", ["a", "b", "c"].map(stop)), day("d2", "2026-01-02", []), day("d3", "2026-01-03", [stop("x")])] };
  puts = [];
  gets = 0;
  getFails = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", fakeFetch);
  vi.stubGlobal("matchMedia", (media: string) => ({ media, matches: /min-width: (1024|900)px/.test(media), addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("scrollTo", () => {});
  Element.prototype.scrollIntoView = () => {};
  location.hash = "#/trip/t1/day:d1";
  app = mount(App, { target: document.body });
  await vi.waitFor(() => expect($(".stop-card")).toBeTruthy());
});
afterEach(async () => {
  // Queues outlive their view on purpose: finish them, or the next test would wait its turn.
  for (let i = 0; i < puts.length; i++) {
    puts[i]!.ok();
    await settle();
  }
  await unmount(app);
  await settle();
  process.off("unhandledRejection", onRejection);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
  expect(rejections).toEqual([]);
});

describe("leaving the day while its order is being saved", () => {
  for (const [name, section] of [["an empty day", "day:d2"], ["a page with no day", "info"]] as const) {
    it(`sends the queued order to the original day after moving to ${name}`, async () => {
      await moveFirst(2);
      expect(puts).toHaveLength(1);
      await goTo(section);
      puts[0]!.ok();
      await settle();
      expect(puts.map((p) => [p.url, p.stopIds.join()])).toEqual([
        ["/api/trips/t1/days/d1/stops", "b,a,c"],
        ["/api/trips/t1/days/d1/stops", "b,c,a"],
      ]);
      puts[1]!.ok();
      await settle();
      expect(server.days.map((d) => d.stops.map((s) => s.id).join())).toEqual(["b,c,a", "", "x"]);
      expect(toast()).toBe("");
    });

    it(`still shows the notice when the save fails after moving to ${name}`, async () => {
      await moveFirst(1);
      await goTo(section);
      puts[0]!.fail();
      await settle();
      expect(toast()).toBe(NETWORK);
    });
  }
});

describe("a reorder queue that outlives its view", () => {
  for (const [name, hash, gone] of [["another trip", "#/trip/t2/day:z1", "Giorno z1"], ["the home page", "#/", ""]] as const) {
    const leaveTrip = async () => {
      location.hash = hash;
      await vi.waitFor(() => expect($(".day-view h2")?.textContent ?? "").toBe(gone));
      await settle();
    };
    it(`finishes on its own trip after going to ${name}`, async () => {
      await moveFirst(2);
      await leaveTrip();
      puts[0]!.ok();
      await settle();
      expect(puts.map((p) => p.url)).toEqual(["/api/trips/t1/days/d1/stops", "/api/trips/t1/days/d1/stops"]);
      puts[1]!.ok();
      await settle();
      expect(server.days[0]!.stops.map((s) => s.id).join()).toBe("b,c,a");
    });
    it(`logs a failure, drops the rest and does not reject after going to ${name}`, async () => {
      await moveFirst(2);
      await leaveTrip();
      puts[0]!.fail();
      await settle();
      expect(puts).toHaveLength(1);
      expect(console.error).toHaveBeenCalledWith("reorder save failed", expect.any(TypeError));
    });
  }

  it("goes before the moves made after coming back to the day", async () => {
    await moveFirst(2); // b,a,c in flight; b,c,a waiting
    await goTo("day:d3");
    await goTo("day:d1");
    await moveFirst(1); // the page still shows a,b,c: the new order is b,a,c
    expect(puts).toHaveLength(1);
    puts[0]!.ok();
    await settle();
    expect(puts.map((p) => p.stopIds.join())).toEqual(["b,a,c", "b,c,a"]);
    puts[1]!.ok();
    await settle();
    expect(puts.map((p) => p.stopIds.join())).toEqual(["b,a,c", "b,c,a", "b,a,c"]);
    puts[2]!.ok();
    await settle();
    await key(" ");
    expect(ids(".reorder-item")).toBe("b,a,c");
    expect(server.days[0]!.stops.map((s) => s.id).join()).toBe("b,a,c");
  });
});

describe("after a failed save or refresh", () => {
  it("keeps the saved order on the cards when only the refresh failed", async () => {
    await moveFirst(1);
    getFails = true;
    puts[0]!.ok();
    await settle();
    await key(" ");
    await toggle();
    expect(ids(".stop-card")).toBe("b,a,c");
    expect(toast()).toBe(NETWORK);
  });

  it("reads the trip again, so a save that was applied anyway shows", async () => {
    await moveFirst(1);
    const before = gets;
    puts[0]!.fail(true);
    await settle();
    expect(gets).toBe(before + 1);
    await key(" ");
    expect(ids(".reorder-item")).toBe("b,a,c");
    expect(toast()).toBe(NETWORK);
  });

  it("includes a stop added meanwhile in the next order, with the row still held", async () => {
    await moveFirst(1);
    server.days[0]!.stops.push(stop("n"));
    puts[0]!.fail();
    await settle();
    await key("ArrowDown");
    expect(puts[1]!.stopIds.join()).toBe("b,a,c,n");
  });

  it("restores the order and does not reject when the refresh fails too", async () => {
    await moveFirst(1);
    getFails = true;
    puts[0]!.fail();
    await settle();
    expect(ids(".reorder-item")).toBe("a,b,c");
    expect(toast()).toBe(NETWORK);
  });
});

it("numbers the open detail like the cards while the save is running", async () => {
  await moveFirst(1);
  await key(" ");
  await toggle();
  expect(ids(".stop-card")).toBe("b,a,c");
  $('[data-stop-id="b"] .stop-open')!.click();
  await settle();
  expect($(".sd-title")!.textContent).toBe("Tappa b");
  expect($(".sd-num")!.textContent).toBe("1");
  puts[0]!.ok();
  await settle();
  expect($(".sd-num")!.textContent).toBe("1");
});

describe("leaving while the open stop is being edited and moved to another day", () => {
  /** Title and day changed, "Salva" pressed: the edit is in flight, the move comes after it. */
  async function saveEditAndMove() {
    $('[data-stop-id="a"] .stop-open')!.click();
    await settle();
    [...document.querySelectorAll("button")].find((b) => b.textContent!.trim() === "Modifica")!.click();
    await settle();
    const title = $(".edit-form input")! as HTMLInputElement;
    title.value = "Nuovo";
    title.dispatchEvent(new Event("input", { bubbles: true }));
    const select = $(".edit-form select") as HTMLSelectElement;
    select.value = "d3";
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
    $(".edit-form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(puts.map((p) => p.method)).toEqual(["PATCH"]);
  }
  async function leaveTo(hash: string) {
    location.hash = hash;
    const confirm = await vi.waitFor(() => {
      const b = [...document.querySelectorAll("button")].find((x) => x.textContent!.trim() === "Esci senza salvare");
      expect(b).toBeTruthy();
      return b!;
    });
    await settle();
    confirm.click();
    await vi.waitFor(() => expect($(".day-view h2")?.textContent ?? "").not.toBe("Giorno d1"));
    await settle();
  }

  it("shows the notice on the trip page when the move fails after leaving", async () => {
    await saveEditAndMove();
    await leaveTo("#/trip/t1/info");
    puts[0]!.ok();
    await settle();
    expect(puts.map((p) => p.method)).toEqual(["PATCH", "PUT"]);
    puts[1]!.fail();
    await settle();
    expect(toast()).toBe(NETWORK);
  });

  for (const [name, hash] of [["a page with no day", "#/trip/t1/info"], ["another trip", "#/trip/t2/day:z1"], ["the home page", "#/"]] as const) {
    it(`moves the stop within its own trip after going to ${name}`, async () => {
      await saveEditAndMove();
      await leaveTo(hash);
      puts[0]!.ok();
      await settle();
      expect(puts.slice(1).map((p) => [p.url, p.stopIds.join()])).toEqual([["/api/trips/t1/days/d3/stops", "x,a"]]);
      puts[1]!.ok();
      await settle();
    });
  }
});

describe("a note that cannot be saved", () => {
  async function sendNote() {
    $('[data-stop-id="a"] .stop-open')!.click();
    await settle();
    const field = $(".notes-add textarea") as HTMLTextAreaElement;
    field.value = "Bello";
    field.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    $(".notes-add")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(puts.map((p) => p.method)).toEqual(["POST"]);
  }
  it("says so on the trip page after leaving the day", async () => {
    await sendNote();
    await goTo("info");
    puts[0]!.fail();
    await settle();
    expect(toast()).toBe(NETWORK);
  });
  it("says so in Italian next to the form while the stop is open", async () => {
    await sendNote();
    puts[0]!.fail();
    await settle();
    expect($(".notes-add")!.parentElement!.textContent).toContain(NETWORK);
    expect(toast()).toBe("");
  });
});
