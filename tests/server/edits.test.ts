import { describe, expect, it } from "vitest";
import { TripPlan, type Stop } from "../../src/shared/trip.js";
import { BadRequestError, NotFoundError } from "../../src/server/errors.js";
import { deleteStop, editStop, setDayStops } from "../../src/server/trips/edits.js";

function stop(id: string, over: Partial<Stop> = {}): Stop {
  return {
    id, startTime: "10:00", endTime: "11:00", timeLabel: null, title: `Stop ${id}`, summary: "",
    lat: 0, lng: 0, wiki: null, commons: null, badge: null, badgeType: "tag", bookingId: null, places: [], ...over,
  };
}
function day(id: string, stops: Stop[]) {
  return { id, date: "2026-05-01", title: `Giorno ${id}`, kicker: "", intro: "", gmapsUrl: null, stops };
}
const plan: TripPlan = {
  id: "a", slug: "a", title: "A", destination: "X", startDate: "2026-05-01", endDate: "2026-05-02",
  status: "planned", intro: "", timezone: "Europe/Rome",
  theme: { primary: "#112233", accent: "#445566", eyebrow: "" }, homeBase: null,
  days: [day("d1", [stop("s1"), stop("s2")]), day("d2", [stop("s3")])],
  guide: [], bookings: [],
};
const ids = (p: TripPlan, d: number) => p.days[d]!.stops.map((s) => s.id);

describe("edits", () => {
  it("edits a stop without mutating the input", () => {
    const out = editStop(plan, "s2", { title: "Nuovo", endTime: null, timeLabel: "sera" });
    expect(out.days[0]!.stops[1]).toMatchObject({ title: "Nuovo", endTime: null, timeLabel: "sera", startTime: "10:00" });
    expect(plan.days[0]!.stops[1]!.title).toBe("Stop s2");
  });
  it("rejects empty patch and unknown stop", () => {
    expect(() => editStop(plan, "s1", {})).toThrow(BadRequestError);
    expect(() => editStop(plan, "zz", { title: "x" })).toThrow(NotFoundError);
  });
  it("deletes a stop", () => {
    expect(ids(deleteStop(plan, "s1"), 0)).toEqual(["s2"]);
    expect(() => deleteStop(plan, "zz")).toThrow(NotFoundError);
  });
  it("reorders a day", () => {
    expect(ids(setDayStops(plan, "d1", ["s2", "s1"]), 0)).toEqual(["s2", "s1"]);
  });
  it("moves a stop between days", () => {
    const out = setDayStops(plan, "d2", ["s3", "s1"]);
    expect(ids(out, 0)).toEqual(["s2"]);
    expect(ids(out, 1)).toEqual(["s3", "s1"]);
    const emptied = setDayStops(plan, "d2", ["s3", "s1", "s2"]);
    expect(ids(emptied, 0)).toEqual([]);
  });
  it("rejects incomplete or foreign stop lists", () => {
    expect(() => setDayStops(plan, "d1", ["s1"])).toThrow("La lista deve contenere tutte le tappe del giorno");
    expect(() => setDayStops(plan, "d1", ["s1", "s2", "nope"])).toThrow(BadRequestError);
    expect(() => setDayStops(plan, "d1", ["s1", "s2", "s2"])).toThrow(BadRequestError);
    expect(() => setDayStops(plan, "dx", ["s1"])).toThrow(NotFoundError);
  });
});
