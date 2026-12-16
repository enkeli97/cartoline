import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Nearest ancestor directory that contains package.json. Works the same from
 * `src/` (tsx, tests) and from the compiled `dist/node/src/` tree.
 */
export function projectRoot(fromUrl: string = import.meta.url): string {
  let dir = dirname(fileURLToPath(fromUrl));
  for (;;) {
    if (existsSync(join(dir, "package.json"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error("package.json non trovato");
    dir = parent;
  }
}

export function projectPath(...segments: string[]): string {
  return join(projectRoot(), ...segments);
}
