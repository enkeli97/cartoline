const LITERAL = /"([^"]*)"|'([^']*)'|`([^`]*)`/g;
const literals = (code: string) => [...code.matchAll(LITERAL)].map((m) => m[1] ?? m[2] ?? m[3] ?? "").join(" ");

/**
 * Classes a source sets, read only where a class can be: class="…" and className (strings inside
 * their expressions included), class:name, classList calls. `badge-{type}` gives `badge-*`.
 */
export function usedClasses(source: string): string[] {
  const code = source.replace(/<style>[\s\S]*<\/style>/g, "");
  const found: string[] = [...code.matchAll(/\bclass:([\w-]+)/g)].map((m) => m[1]!);
  const text = (value: string) => {
    const strings = [...value.matchAll(/\{([^}]*)\}/g)].map((m) => literals(m[1]!));
    found.push(...[value.replace(/\$?\{[^}]*\}/g, "*"), ...strings].join(" ").split(/\s+/));
  };
  for (const m of code.matchAll(/\bclass(?:Name)?\s*[=:]\s*(?:"((?:\{[^}]*\}|[^"{])*)"|\{([^}]*)\})/g)) text(m[1] ?? literals(m[2]!));
  for (const m of code.matchAll(/\bclassList\.\w+\(([^)]*)\)/g)) text(literals(m[1]!));
  return [...new Set(found)].filter((c) => /[\w-]/.test(c));
}

export function unusedClasses(css: string, sources: string[]): string[] {
  const used = sources.flatMap(usedClasses).map((c) => new RegExp(`^${c.replaceAll("*", "[\\w-]*")}$`));
  const classes = css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-z][\w-]*)/gi);
  return [...new Set([...classes].map((m) => m[1]!))].filter((c) => !used.some((u) => u.test(c)));
}
