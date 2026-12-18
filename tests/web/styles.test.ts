import { globSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const STYLES = "src/web/styles";
const markup = globSync("src/web/**/*.{svelte,ts}")
  .map((f) => readFileSync(f, "utf8").replace(/<style>[\s\S]*<\/style>/, ""))
  .join("\n");

it.each(["base.css", "layout.css"])("%s has no class that the app does not use", (file) => {
  const css = readFileSync(`${STYLES}/${file}`, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const classes = [...new Set([...css.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]!))];
  expect(classes.length).toBeGreaterThan(0);
  expect(classes.filter((c) => !new RegExp(`(?<![\\w-])${c}(?![\\w-])`).test(markup))).toEqual([]);
});
