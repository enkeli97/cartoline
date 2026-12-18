import { describe, expect, it } from "vitest";
import { countdownLabel, daysBetween, effectiveStatus, featuredTrip, localISODate, tripSections } from "../../src/web/lib/home.js";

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
      ["Passati e idee", ["a", "d"]],
    ]);
  });

  it("past trips and ideas share one section: past ones first, newest first, then the ideas", () => {
    const trips = [
      t("i1", "2027-09-01", "2027-09-02", "idea"),
      t("old", "2025-05-01", "2025-05-03", "done"),
      t("i2", "2027-03-01", "2027-03-02", "idea"),
      t("new", "2026-11-01", "2026-11-05", "planned"), // past by its dates
    ];
    const titles = (list: typeof trips) => tripSections(list, null, "2026-12-16").map((x) => [x.title, x.trips.map((y) => y.id)]);
    expect(titles(trips)).toEqual([["Passati e idee", ["new", "old", "i1", "i2"]]]);
    expect(titles(trips.filter((x) => x.status === "idea"))).toEqual([["Idee", ["i1", "i2"]]]);
    expect(titles(trips.filter((x) => x.status !== "idea"))).toEqual([["Passati", ["new", "old"]]]);
  });

  it("a planned trip whose dates have passed is listed as past", () => {
    const trips = [t("p", "2026-11-01", "2026-11-05", "planned"), t("n", "2027-04-22", "2027-04-25", "planned")];
    const s = tripSections(trips, "n", "2026-12-16");
    expect(s.map((x) => [x.title, x.trips.map((y) => y.id)])).toEqual([["Passati", ["p"]]]);
  });

  it("a second trip running at the same time goes under In corso, not Prossimi", () => {
    const trips = [t("a", "2026-12-14", "2026-12-18", "planned"), t("b", "2026-12-15", "2026-12-17", "planned")];
    const f = featuredTrip(trips, "2026-12-16")!;
    const s = tripSections(trips, f.trip.id, "2026-12-16");
    expect(s.map((x) => [x.title, x.trips.map((y) => y.id)])).toEqual([["In corso", ["b"]]]);
  });

  it("effectiveStatus leaves done, idea and ongoing alone", () => {
    expect(effectiveStatus(t("a", "2026-01-01", "2026-01-02", "idea"), "2026-12-16")).toBe("idea");
    expect(effectiveStatus(t("a", "2026-01-01", "2026-01-02", "done"), "2026-12-16")).toBe("done");
    expect(effectiveStatus(t("a", "2026-01-01", "2026-01-02", "ongoing"), "2026-12-16")).toBe("ongoing");
  });

  it("effectiveStatus at the date boundaries", () => {
    expect(effectiveStatus(t("a", "2026-12-10", "2026-12-16", "planned"), "2026-12-16")).toBe("ongoing"); // endDate == today
    expect(effectiveStatus(t("a", "2026-12-16", "2026-12-18", "planned"), "2026-12-16")).toBe("ongoing"); // startDate == today
    expect(effectiveStatus(t("a", "2026-12-10", "2026-12-15", "planned"), "2026-12-16")).toBe("done");
    expect(effectiveStatus(t("a", "2026-12-17", "2026-12-18", "planned"), "2026-12-16")).toBe("planned");
  });

  it("features a trip ending today and one starting today", () => {
    expect(featuredTrip([t("e", "2026-12-14", "2026-12-16", "planned")], "2026-12-16")!.label).toBe("In viaggio · giorno 3 di 3");
    expect(featuredTrip([t("s", "2026-12-16", "2026-12-17", "planned")], "2026-12-16")!.label).toBe("In viaggio · giorno 1 di 2");
  });

  it("a planned-past trip is not featured and sits in Passati next to a featured upcoming one", () => {
    const trips = [t("p", "2026-11-01", "2026-11-05", "planned"), t("n", "2027-04-22", "2027-04-25", "planned")];
    const f = featuredTrip(trips, "2026-12-16")!;
    expect(f.trip.id).toBe("n");
    expect(tripSections(trips, f.trip.id, "2026-12-16").map((x) => [x.title, x.trips.map((y) => y.id)])).toEqual([["Passati", ["p"]]]);
  });
});
