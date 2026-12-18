import { describe, expect, it } from "vitest";
import { tiltFor } from "../../src/web/lib/postcard.js";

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
