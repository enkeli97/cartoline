import { afterEach, expect, it, vi } from "vitest";
import { reducedMotion, scrollBehavior } from "../../src/web/lib/motion.js";

afterEach(() => vi.unstubAllGlobals());

it.each([
  [true, "auto"],
  [false, "smooth"],
])("reduced motion %s scrolls %s", (matches, behavior) => {
  vi.stubGlobal("window", { matchMedia: (q: string) => ({ matches: matches && q === "(prefers-reduced-motion: reduce)" }) });
  expect(reducedMotion()).toBe(matches);
  expect(scrollBehavior()).toBe(behavior);
});
