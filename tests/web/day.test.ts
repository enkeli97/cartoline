import { describe, expect, it } from "vitest";
import { markerState, routeLatLngs, stopMarkers } from "../../src/web/lib/format.js";
import type { Day, Stop } from "../../src/shared/trip.js";

const stop = (id: string, lat: number, lng: number): Stop => ({
  id,
  startTime: null,
  endTime: null,
  timeLabel: null,
  title: id,
  summary: "",
  lat,
  lng,
  wiki: null,
  commons: null,
  badge: null,
  badgeType: "tag",
  bookingId: null,
  places: [],
});
const day = (stops: Stop[]): Day => ({ id: "d1", date: "2026-03-10", title: "t", kicker: "k", intro: "", gmapsUrl: null, stops });
const home = { name: "Hotel", lat: 53.3, lng: -6.2 };

describe("day map helpers", () => {
  const d = day([stop("a", 1, 2), stop("b", 3, 4)]);
  it("stopMarkers puts home first and numbers stops from 1", () => {
    expect(stopMarkers(d, home)).toEqual([
      { lat: 53.3, lng: -6.2, label: "H", kind: "home" },
      { lat: 1, lng: 2, label: "1", kind: "stop" },
      { lat: 3, lng: 4, label: "2", kind: "stop" },
    ]);
  });
  it("stopMarkers without homeBase has only stops", () => {
    expect(stopMarkers(d, null).map((m) => m.label)).toEqual(["1", "2"]);
    expect(stopMarkers(day([]), null)).toEqual([]);
  });
  it("routeLatLngs follows home then stop order", () => {
    expect(routeLatLngs(d, home)).toEqual([[53.3, -6.2], [1, 2], [3, 4]]);
    expect(routeLatLngs(d, null)).toEqual([[1, 2], [3, 4]]);
  });
  it("markerState reflects checks", () => {
    const checks = [{ stopId: "a" }];
    expect(markerState(d.stops[0]!, checks)).toBe("done");
    expect(markerState(d.stops[1]!, checks)).toBe("todo");
  });
});
