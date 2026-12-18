import { mount, unmount } from "svelte";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import TripList from "../../../src/web/views/TripList.svelte";

const trip = (id: string, startDate: string, endDate: string, status = "planned") => ({
  id, slug: id, title: id, destination: "Prova", startDate, endDate, status, theme: { primary: "#224466", accent: "#cc8800", eyebrow: "" },
});
let home: Record<string, unknown>;
let trips: ReturnType<typeof trip>[];

beforeEach(() => {
  trips = [trip("passato", "2025-05-01", "2025-05-04"), trip("in-corso", "2026-05-01", "2026-05-03")];
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 4, 2, 12) });
  vi.stubGlobal("fetch", async (path: unknown) =>
    new Response(JSON.stringify(path === "/api/trips" ? trips : [])));
});
afterEach(async () => {
  await unmount(home);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("the trip under way is the large postcard with its badge and opens on today; a past one opens on Info", async () => {
  home = mount(TripList, { target: document.body });
  const cards = await vi.waitFor(() => {
    const found = [...document.querySelectorAll<HTMLAnchorElement>("main a")];
    expect(found).toHaveLength(2);
    return found;
  });
  const [featured, past] = cards as [HTMLAnchorElement, HTMLAnchorElement];
  expect(featured.getAttribute("href")).toBe("#/trip/in-corso/today");
  expect(featured.textContent).toContain("In viaggio · giorno 2 di 3");
  expect(past.getAttribute("href")).toBe("#/trip/passato/info");
  expect(past.classList.contains("done")).toBe(true);
});

it("a past trip and an idea share a section, each drawn as its own kind", async () => {
  trips = [trip("idea", "2027-01-01", "2027-01-03", "idea"), trip("passato", "2025-05-01", "2025-05-04")];
  home = mount(TripList, { target: document.body });
  const cards = await vi.waitFor(() => {
    const found = [...document.querySelectorAll("main section a")];
    expect(found).toHaveLength(2);
    return found;
  });
  expect([...document.querySelectorAll("main h2")].map((h) => h.textContent)).toEqual(["Passati e idee"]);
  expect(cards.map((c) => [c.querySelector(".title")!.textContent, c.classList.contains("done"), c.classList.contains("idea")])).toEqual([
    ["passato", true, false],
    ["idea", false, true],
  ]);
});
