import { mkdirSync, realpathSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { projectPath, projectRoot } from "../../src/server/paths.js";

let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("projectRoot", () => {
  it("finds the same root from src/ and from a compiled dist/node tree", () => {
    dir = mkdtempSync(join(tmpdir(), "cartoline-paths-"));
    writeFileSync(join(dir, "package.json"), "{}");
    const src = join(dir, "src/server/db");
    const built = join(dir, "dist/node/src/server/db");
    mkdirSync(src, { recursive: true });
    mkdirSync(built, { recursive: true });
    const a = projectRoot(pathToFileURL(join(src, "index.js")).href);
    const b = projectRoot(pathToFileURL(join(built, "index.js")).href);
    expect(a).toBe(b);
    expect(realpathSync(a)).toBe(realpathSync(dir));
  });

  it("throws when no package.json exists above", () => {
    dir = mkdtempSync(join(tmpdir(), "cartoline-paths-"));
    expect(() => projectRoot(pathToFileURL(join(dir!, "x.js")).href)).toThrow("package.json non trovato");
  });

  it("projectPath joins segments under the real project root", () => {
    expect(projectPath("drizzle")).toMatch(/drizzle$/);
    expect(projectPath("dist", "web")).toMatch(/dist\/web$/);
  });
});
