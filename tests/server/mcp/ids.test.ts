import { describe, expect, it } from "vitest";
import { newId, tripSlug } from "../../../src/server/mcp/ids.js";
import { compact } from "../../../src/server/mcp/compact.js";

describe("ids", () => {
  it("ids are unique and never reused", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      const id = newId("lisbona-2027");
      expect(id).toMatch(/^lisbona-2027-[a-z0-9]{8}$/);
      seen.add(id);
    }
    expect(seen.size).toBe(1000);
  });

  it("newId skips ids that are taken", () => {
    let calls = 0;
    const id = newId("x", () => ++calls < 3);
    expect(calls).toBe(3);
    expect(id).toMatch(/^x-[a-z0-9]{8}$/);
  });

  it("tripSlug strips accents and punctuation", () => {
    expect(tripSlug("Lisbona, Portogallo", 2027, new Set())).toBe("lisbona-portogallo-2027");
    expect(tripSlug("  Città   del Messico!", 2028, new Set())).toBe("citta-del-messico-2028");
    expect(tripSlug("???", 2028, new Set())).toBe("viaggio-2028");
  });

  it("tripSlug suffixes on clash", () => {
    expect(tripSlug("Lisbona", 2027, new Set(["lisbona-2027"]))).toBe("lisbona-2027-2");
    expect(tripSlug("Lisbona", 2027, new Set(["lisbona-2027", "lisbona-2027-2"]))).toBe("lisbona-2027-3");
  });
});

describe("compact", () => {
  it("drops nulls, undefined, empty strings, empty arrays and empty objects", () => {
    expect(
      compact({ a: null, b: undefined, c: "", d: [], e: {}, f: 0, g: false, h: "x", i: [{ j: null, k: 1 }], l: { m: "" } }),
    ).toEqual({ f: 0, g: false, h: "x", i: [{ k: 1 }] });
  });
});
