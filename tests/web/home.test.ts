import { describe, expect, it } from "vitest";
import { countdownLabel, daysBetween, featuredTrip, localISODate, tripSections } from "../../src/web/lib/home.js";

type S = "idea" | "planned" | "ongoing" | "done";
const t = (id: string, startDate: string, endDate: string, status: S) => ({ id, startDate, endDate, status });

describe("home helpers", () => {
  it("daysBetween counts calendar days", () => {
    expect(daysBetween("2026-12-16", "2026-12-28")).toBe(12);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
    expect(daysBetween("2027-03-27", "2027-03-29")).toBe(2); // across a DST change
    expect(daysBetween("2026-12-16", "2026-12-16")).toBe(0);
  });

  it("countdownLabel speaks Italian", () => {
    expect(countdownLabel(0)).toBe("Si parte oggi");
    expect(countdownLabel(1)).toBe("Si parte domani");
    expect(countdownLabel(12)).toBe("Tra 12 giorni");
  });

  it("localISODate uses the device's local calendar day", () => {
    expect(localISODate(new Date(2026, 11, 16, 23, 59))).toBe("2026-12-16");
    expect(localISODate(new Date(2027, 0, 5, 0, 1))).toBe("2027-01-05");
  });

  it("features the ongoing trip first", () => {
    const trips = [
      t("next", "2026-12-20", "2026-12-22", "planned"),
      t("now", "2026-12-15", "2026-12-18", "planned"),
      t("old", "2026-12-10", "2026-12-12", "done"),
    ];
    const f = featuredTrip(trips, "2026-12-16")!;
    expect(f.trip.id).toBe("now");
    expect(f.kind).toBe("ongoing");
    expect(f.label).toBe("In viaggio · giorno 2 di 4");
  });

  it("features a trip marked ongoing even outside its dates", () => {
    const f = featuredTrip([t("a", "2026-12-01", "2026-12-03", "ongoing")], "2026-12-16")!;
    expect(f.kind).toBe("ongoing");
    expect(f.label).toBe("In viaggio");
  });

  it("otherwise features the nearest upcoming trip with a countdown", () => {
    const trips = [
      t("far", "2027-04-22", "2027-04-25", "planned"),
      t("near", "2026-12-28", "2026-12-30", "planned"),
      t("idea", "2026-12-20", "2026-12-21", "idea"),
      t("old", "2026-12-10", "2026-12-12", "done"),
    ];
    const f = featuredTrip(trips, "2026-12-16")!;
    expect(f.trip.id).toBe("near");
    expect(f.kind).toBe("upcoming");
    expect(f.label).toBe("Tra 12 giorni");
  });

  it("features nothing when there is no current or future trip", () => {
    expect(featuredTrip([], "2026-12-16")).toBeNull();
    expect(featuredTrip([t("old", "2026-12-10", "2026-12-12", "done"), t("i", "2027-01-01", "2027-01-02", "idea")], "2026-12-16")).toBeNull();
  });

  it("tripSections groups the rest by status in a fixed order, skipping empty ones", () => {
    const trips = [
      t("a", "2026-12-10", "2026-12-12", "done"),
      t("b", "2027-04-22", "2027-04-25", "planned"),
      t("c", "2027-06-01", "2027-06-02", "planned"),
      t("d", "2027-09-01", "2027-09-02", "idea"),
    ];
    const s = tripSections(trips, "b");
    expect(s.map((x) => [x.title, x.trips.map((y) => y.id)])).toEqual([
      ["Prossimi", ["c"]],
      ["Passati", ["a"]],
      ["Idee", ["d"]],
    ]);
  });
});
