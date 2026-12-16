// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { applyTheme } from "../../src/web/lib/theme.js";

describe("applyTheme", () => {
  it("sets the four variables", () => {
    const el = document.createElement("div");
    applyTheme(el, { primary: "#1a6b3c", accent: "#c9a227", eyebrow: "x" });
    expect(el.style.getPropertyValue("--c-primary")).toBe("#1a6b3c");
    expect(el.style.getPropertyValue("--c-accent")).toBe("#c9a227");
    expect(el.style.getPropertyValue("--c-primary-deep")).toMatch(/^#[0-9a-f]{6}$/);
    expect(el.style.getPropertyValue("--c-accent-soft")).toMatch(/^#[0-9a-f]{6}$/);
    expect(el.style.getPropertyValue("--c-primary-deep")).not.toBe("#1a6b3c");
  });
});
