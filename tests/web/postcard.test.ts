import { describe, expect, it } from "vitest";
import { postmarkLabel, tiltFor } from "../../src/web/lib/postcard.js";

describe("tiltFor", () => {
  const ids = Array.from({ length: 20 }, (_, i) => `trip-${i}`);
  it("is stable and within -1..1", () => {
    for (const id of [...ids, "", "città-è"]) {
      expect(tiltFor(id)).toBe(tiltFor(id));
      expect(Math.abs(tiltFor(id))).toBeLessThanOrEqual(1);
    }
  });
  it("spreads similar ids over both directions", () => {
    const t = ids.map(tiltFor);
    expect(new Set(t).size).toBeGreaterThan(10);
    expect(Math.min(...t)).toBeLessThan(-0.3);
    expect(Math.max(...t)).toBeGreaterThan(0.3);
  });
});

describe("postmarkLabel", () => {
  const t = { destination: "Dublino, Irlanda", title: "Dublino '26", endDate: "2026-12-12" };
  it("uses the place before the comma and the last day", () => {
    expect(postmarkLabel(t)).toEqual({ place: "DUBLINO", date: "12·12·26" });
  });
  it("falls back to the title without a destination", () => {
    expect(postmarkLabel({ ...t, destination: " " }).place).toBe("DUBLINO '26");
    expect(postmarkLabel({ ...t, destination: ", Irlanda" }).place).toBe("DUBLINO '26");
  });
  it("cuts a long name to 12 characters", () => {
    expect(postmarkLabel({ ...t, destination: "San Francisco de Quito" }).place).toBe("SAN FRANCIS…");
  });
});
