import { describe, expect, it } from "vitest";
import { formatDateRange, formatDayChip, formatStopTime, progress } from "../../src/web/lib/format.js";
import type { Day, Stop, TripDoc } from "../../src/shared/trip.js";

const stop = (over: Partial<Stop> = {}): Stop => ({
  id: "s1",
  startTime: null,
  endTime: null,
  timeLabel: null,
  title: "t",
  summary: "",
  lat: 0,
  lng: 0,
  wiki: null,
  commons: null,
  badge: null,
  badgeType: "tag",
  bookingId: null,
  places: [],
  ...over,
});

describe("formatStopTime", () => {
  it("handles nulls", () => {
    expect(formatStopTime(stop({ startTime: "10:00", endTime: "11:30" }))).toBe("10:00 – 11:30");
    expect(formatStopTime(stop({ startTime: "20:15", timeLabel: "Dalle 20:15" }))).toBe("Dalle 20:15");
    expect(formatStopTime(stop({ startTime: "10:00" }))).toBe("10:00");
    expect(formatStopTime(stop())).toBe("");
  });
  it("falls back to the label when there are no times", () => {
    expect(formatStopTime(stop({ timeLabel: "Sera" }))).toBe("Sera");
  });
});

describe("formatDayChip", () => {
  it("gives Italian short weekday and day number", () => {
    expect(formatDayChip({ date: "2026-12-10" } as Day)).toBe("Gio 10");
    expect(formatDayChip({ date: "2026-12-13" } as Day)).toBe("Dom 13");
  });
});

describe("progress", () => {
  it("counts checked stops over all days", () => {
    const doc = {
      days: [{ stops: [stop({ id: "a" }), stop({ id: "b" })] }, { stops: [stop({ id: "c" })] }],
      checks: [
        { stopId: "a", doneAt: "x", doneBy: "u" },
        { stopId: "gone", doneAt: "x", doneBy: "u" },
      ],
    } as unknown as TripDoc;
    expect(progress(doc)).toEqual({ done: 1, total: 3 });
  });
  it("handles a trip with no stops", () => {
    expect(progress({ days: [], checks: [] } as unknown as TripDoc)).toEqual({ done: 0, total: 0 });
  });
});

describe("formatBookingWhen", () => {
  it("formats and handles null", async () => {
    const { formatBookingWhen } = await import("../../src/web/lib/format.js");
    expect(formatBookingWhen("2026-12-10T10:00")).toBe("Gio 10 · 10:00");
    expect(formatBookingWhen(null)).toBe("");
  });
  it("shows only the day for a date without a time, and keeps a real midnight", async () => {
    const { formatBookingWhen } = await import("../../src/web/lib/format.js");
    expect(formatBookingWhen("2026-12-10")).toBe("Gio 10");
    expect(formatBookingWhen("2026-12-10T00:00")).toBe("Gio 10 · 00:00");
  });
});

describe("compareBookings", () => {
  it("puts a date-only booking before the timed ones of its day, and undated ones last", async () => {
    const { compareBookings } = await import("../../src/web/lib/format.js");
    const sorted = [null, "2026-12-11", "2026-12-10T00:00", "2026-12-10", "2026-12-09T21:00"]
      .map((startsAt) => ({ startsAt }))
      .sort(compareBookings)
      .map((b) => b.startsAt);
    expect(sorted).toEqual(["2026-12-09T21:00", "2026-12-10", "2026-12-10T00:00", "2026-12-11", null]);
  });
});

describe("formatDateRange", () => {
  it("writes a shared month and year once", () => {
    expect(formatDateRange("2026-04-22", "2026-04-25")).toBe("22 – 25 apr 2026");
  });
  it("writes both months within a year", () => {
    expect(formatDateRange("2026-04-28", "2026-05-02")).toBe("28 apr – 2 mag 2026");
  });
  it("writes both years across New Year", () => {
    expect(formatDateRange("2026-12-28", "2027-01-02")).toBe("28 dic 2026 – 2 gen 2027");
  });
  it("collapses a single day", () => {
    expect(formatDateRange("2026-04-22", "2026-04-22")).toBe("22 apr 2026");
  });
});
