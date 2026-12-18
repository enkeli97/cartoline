import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { FONT_STACKS } from "../../src/web/lib/theme.js";

const read = (p: string) => readFileSync(join("src/web", p), "utf8");
const css = read("styles/fonts.css");
const families = new Set([...css.matchAll(/font-family: "([^"]+)"/g)].map((m) => m[1]!));
const first = (stack: string) => /^\s*'([^']+)'/.exec(stack)![1]!;

describe("fonts", () => {
  it("every heading font a theme can choose, and the text fonts, are served by the app", () => {
    for (const stack of Object.values(FONT_STACKS)) expect(families).toContain(first(stack));
    for (const m of read("styles/tokens.css").matchAll(/--font-\w+:([^;]+);/g)) expect(families).toContain(first(m[1]!));
  });
  it("every file exists, with its licence beside it", () => {
    const files = [...css.matchAll(/url\("([^"]+)"\)/g)].map((m) => join("src/web/styles", m[1]!));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      expect(existsSync(f), f).toBe(true);
      expect(readFileSync(join(dirname(f), "OFL.txt"), "utf8")).toContain("SIL OPEN FONT LICENSE");
    }
  });
  it("the page loads nothing from other sites", () => {
    expect(read("index.html")).not.toMatch(/https?:\/\//);
    expect(css).not.toMatch(/https?:\/\//);
  });
});
