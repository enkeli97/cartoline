import { describe, expect, it } from "vitest";
import { safeHttpUrl } from "../../src/web/lib/format.js";

describe("safeHttpUrl", () => {
  it("accepts http(s) only", () => {
    expect(safeHttpUrl("https://maps.google.com/x?a=1")).toBe("https://maps.google.com/x?a=1");
    expect(safeHttpUrl("http://example.org/")).toBe("http://example.org/");
    for (const bad of ["javascript:alert(1)", "data:text/html,x", "/relative", "not a url", "", null, undefined])
      expect(safeHttpUrl(bad)).toBeNull();
  });
});
