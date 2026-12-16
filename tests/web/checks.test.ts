import { describe, expect, it } from "vitest";
import { applyCheck, createCheckSequencer, revertCheck } from "../../src/web/lib/checks.js";
import type { Check } from "../../src/shared/trip.js";

const entry = (stopId: string): Check => ({ stopId, doneAt: "2026-03-10T10:00:00Z", doneBy: "u1" });

describe("createCheckSequencer", () => {
  it("only the latest request per stop is latest", () => {
    const s = createCheckSequencer();
    const a = s.next("x");
    const b = s.next("x");
    expect(s.isLatest("x", a)).toBe(false);
    expect(s.isLatest("x", b)).toBe(true);
  });
  it("stops are independent", () => {
    const s = createCheckSequencer();
    const a = s.next("x");
    s.next("y");
    expect(s.isLatest("x", a)).toBe(true);
  });
  it("on/off/on with the first request failing keeps the final state", () => {
    const s = createCheckSequencer();
    let checks: Check[] = [];
    const fail = (seq: number, applied: boolean, had: Check | undefined) => {
      if (s.isLatest("x", seq)) checks = revertCheck(checks, "x", applied, had);
    };
    const s1 = s.next("x");
    checks = applyCheck(checks, "x", true, entry("x"));
    s.next("x");
    checks = applyCheck(checks, "x", false, entry("x"));
    s.next("x");
    checks = applyCheck(checks, "x", true, entry("x"));
    fail(s1, true, undefined);
    expect(checks).toHaveLength(1);
  });
  it("the latest failing request rolls back", () => {
    const s = createCheckSequencer();
    const seq = s.next("x");
    let checks = applyCheck([], "x", true, entry("x"));
    if (s.isLatest("x", seq)) checks = revertCheck(checks, "x", true, undefined);
    expect(checks).toEqual([]);
  });
});
