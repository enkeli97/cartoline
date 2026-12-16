import { describe, expect, it } from "vitest";
import {
  GUIDE_SECTIONS,
  TRIP_SECTIONS,
  dayEntries,
  landingSection,
  phoneTabs,
  sectionTitle,
  todayDayId,
} from "../../src/web/lib/navigation.js";

const days = [
  { id: "d1", date: "2026-12-10", title: "Ovest & Docklands" },
  { id: "d2", date: "2026-12-11", title: "Medioevo" },
];

describe("navigation", () => {
  it("todayDayId finds the day with today's date", () => {
    expect(todayDayId(days, "2026-12-11")).toBe("d2");
    expect(todayDayId(days, "2026-12-12")).toBeNull();
  });
  it("phoneTabs has Oggi only on a trip day", () => {
    expect(phoneTabs(days, "2026-12-10")).toEqual(["oggi", "giorni", "guida", "altro"]);
    expect(phoneTabs(days, "2027-01-01")).toEqual(["giorni", "guida", "altro"]);
  });
  it("landingSection goes to today's day, else Info", () => {
    expect(landingSection(days, "2026-12-10")).toBe("day:d1");
    expect(landingSection(days, "2026-11-01")).toBe("info");
  });
  it("labels are the unified ones", () => {
    expect(GUIDE_SECTIONS.map((s) => s.label)).toEqual(["Cibo", "Arte", "Storia", "Consigli"]);
    expect(GUIDE_SECTIONS.map((s) => s.id)).toEqual(["food", "art", "history", "tips"]);
    expect(TRIP_SECTIONS.map((s) => s.label)).toEqual(["Info & prenotazioni", "Diario", "Modifiche"]);
    expect(TRIP_SECTIONS.map((s) => s.id)).toEqual(["info", "diary", "history-log"]);
  });
  it("sectionTitle names days and sections", () => {
    expect(sectionTitle("day:d2", days)).toBe("Medioevo");
    expect(sectionTitle("history-log", days)).toBe("Modifiche");
    expect(sectionTitle("food", days)).toBe("Cibo");
    expect(sectionTitle("day:gone", days)).toBe("");
    expect(sectionTitle("nope", days)).toBe("");
  });
  it("dayEntries builds ids, short chips and titles", () => {
    const e = dayEntries(days);
    expect(e.map((x) => x.id)).toEqual(["day:d1", "day:d2"]);
    expect(e[1]!.title).toBe("Medioevo");
    expect(e[0]!.short).toMatch(/10/);
  });
});
