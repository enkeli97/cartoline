function isEmpty(v: unknown): boolean {
  if (v === null || v === undefined || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.keys(v as object).length === 0;
  return false;
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(strip).filter((v) => !isEmpty(v));
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      const s = strip(v);
      if (!isEmpty(s)) out[k] = s;
    }
    return out;
  }
  return value;
}

/** Drops null/undefined/"" values, empty arrays and empty objects, recursively (token economy). */
export function compact<T>(value: T): T {
  return strip(value) as T;
}
