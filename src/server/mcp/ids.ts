import { randomInt } from "node:crypto";

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/**
 * A new global id `<slug>-<8 random [a-z0-9]>`. Never derived from positions or counters,
 * so ids of deleted entities are not reissued. `isTaken` lets callers skip known ids.
 */
export function newId(slug: string, isTaken: (id: string) => boolean = () => false): string {
  for (;;) {
    let suffix = "";
    for (let i = 0; i < 8; i++) suffix += ALPHABET[randomInt(ALPHABET.length)];
    const id = `${slug}-${suffix}`;
    if (!isTaken(id)) return id;
  }
}

/** Lowercase, accents stripped, every run of non-alphanumerics becomes one `-`. */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Trip id/slug from destination and year (`lisbona-2027`), suffixed `-2`, `-3`… on clash. */
export function tripSlug(destination: string, year: number, existingSlugs: Set<string>): string {
  const base = `${slugify(destination) || "viaggio"}-${year}`;
  if (!existingSlugs.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!existingSlugs.has(candidate)) return candidate;
  }
}

/** Generates ids unique within `taken` and records them there. */
export function idGen(slug: string, taken: Set<string>): () => string {
  return () => {
    const id = newId(slug, (x) => taken.has(x));
    taken.add(id);
    return id;
  };
}
