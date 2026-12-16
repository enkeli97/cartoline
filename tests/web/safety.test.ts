import { describe, expect, it } from "vitest";
import { safeHttpUrl } from "../../src/web/lib/format.js";
import { applyCheck, revertCheck } from "../../src/web/lib/checks.js";

describe("safeHttpUrl", () => {
  it("accepts http(s) only", () => {
    expect(safeHttpUrl("https://maps.google.com/x?a=1")).toBe("https://maps.google.com/x?a=1");
    expect(safeHttpUrl("http://example.org/")).toBe("http://example.org/");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "/relative", "not a url", "", null, undefined])
      expect(safeHttpUrl(bad)).toBeNull();
  });
});

describe("check toggling", () => {
  const c = (stopId: string) => ({ stopId, doneAt: "t", doneBy: "" });
  it("stale failure does not overwrite newer optimistic state", () => {
    let checks = [] as ReturnType<typeof c>[];
    const had1 = checks.find((x) => x.stopId === "a");
    checks = applyCheck(checks, "a", true, c("a")); // tap on
    checks = applyCheck(checks, "a", false, c("a")); // tap off
    checks = revertCheck(checks, "a", true, had1); // request 1 fails
    expect(checks).toEqual([]);
  });
  it("reverts when state is still the one applied", () => {
    let checks = applyCheck([], "a", true, c("a"));
    checks = revertCheck(checks, "a", true, undefined);
    expect(checks).toEqual([]);
    const had = c("b");
    checks = revertCheck(applyCheck([had], "b", false, c("b")), "b", false, had);
    expect(checks).toEqual([had]);
  });
});
