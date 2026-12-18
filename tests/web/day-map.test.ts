import { describe, expect, it } from "vitest";
import { dayMapMode, markerAction } from "../../src/web/lib/day-map.js";

describe("dayMapMode", () => {
  it("is a panel beside the list from 900 px, expanded or not", () => {
    expect(dayMapMode(true, false)).toBe("panel");
    expect(dayMapMode(true, true)).toBe("panel");
  });
  it("is a compact strip on the phone until expanded", () => {
    expect(dayMapMode(false, false)).toBe("compact");
    expect(dayMapMode(false, true)).toBe("full");
  });
});

describe("markerAction", () => {
  it("points at the card when the list is beside the map", () => {
    expect(markerAction("panel")).toBe("pulse");
  });
  it("does nothing while the stops are being reordered", () => {
    expect(markerAction("panel", true)).toBe("none");
    expect(markerAction("compact", true)).toBe("none");
    expect(markerAction("full", true)).toBe("none");
  });
  it("opens the detail on the phone, collapsed or full screen", () => {
    expect(markerAction("compact")).toBe("open");
    expect(markerAction("full")).toBe("open");
  });
});
