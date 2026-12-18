import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

/** The logo drawing in `file`, whitespace collapsed. */
export function logoGroup(file: string): string {
  const m = readFileSync(file, "utf8").match(/<g transform="rotate\(-7 32 32\)">[\s\S]*?<\/g>/);
  if (!m) throw new Error(`no logo in ${file}`);
  return m[0].replace(/\s+/g, " ").replace(/> </g, "><");
}
const SOURCE = "src/web/public/brand/logo.svg";

it.each(["src/web/components/BrandMark.svelte"])("%s draws the same logo as logo.svg", (file) => {
  expect(logoGroup(file)).toBe(logoGroup(SOURCE));
});

it.each(["Sidebar", "NavSheet"])("%s uses the logo on its single way home", (name) => {
  const src = readFileSync(`src/web/components/${name}.svelte`, "utf8");
  const buttons = src.match(/<button[^>]*onclick=\{onhome\}>[\s\S]*?<\/button>/g) ?? [];
  expect(buttons).toHaveLength(1);
  expect(buttons[0]).toContain("<BrandMark size={24} />");
  expect(buttons[0]).toContain("Tutti i viaggi");
});
