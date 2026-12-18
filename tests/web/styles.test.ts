import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { unusedClasses } from "./used-classes.js";

const sources = globSync("src/web/**/*.{svelte,ts}").map((f) => readFileSync(f, "utf8"));

it.each(["base.css", "layout.css"])("%s has no class that the app does not use", (file) => {
  expect(unusedClasses(readFileSync(`src/web/styles/${file}`, "utf8"), sources)).toEqual([]);
});

it("a class counts as used only where a class is set", () => {
  const css = ".a .b, .c { } .d-x { } .e { } .f { } .g { } .active { } .primary { } .styled { }";
  const svelte = `<script>const active = true; // primary
    el.classList.toggle("f", on); const html = \`<i class="g \${cls}">\`;</script>
    <p class="a {active ? "b" : ""}" class:c={active}><i class="d-{type}"></i><Icon class={active ? "e" : ""} /></p>
    <style>.styled { color: var(--primary); }</style>`;
  expect(unusedClasses(css, [svelte])).toEqual(["active", "primary", "styled"]);
});
