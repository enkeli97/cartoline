import { describe, expect, it } from "vitest";
import { parseHash, toHash, type Route } from "../../src/web/lib/router.js";

describe("router", () => {
  const routes: Route[] = [
    { name: "trips" },
    { name: "trip", tripId: "dublino-2026", section: "day:d1" },
    ...["food", "art", "history", "tips", "info", "diary", "history-log", "today"].map(
      (section): Route => ({ name: "trip", tripId: "dublino-2026", section }),
    ),
  ];
  it("round-trips every route kind", () => {
    for (const r of routes) expect(parseHash(toHash(r))).toEqual(r);
  });
  it("falls back to trips", () => {
    for (const h of ["", "#", "#/", "#/nope", "#/trip/x/bogus", "#/trip//food", "garbage"])
      expect(parseHash(h)).toEqual({ name: "trips" });
  });
  it("defaults a bare trip to info", () => {
    expect(parseHash("#/trip/abc")).toEqual({ name: "trip", tripId: "abc", section: "info" });
  });
});
