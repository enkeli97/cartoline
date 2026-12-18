import { afterEach, expect, it, vi } from "vitest";
import type { Map } from "leaflet";
import { calmPans, reducedMotion, scrollBehavior } from "../../src/web/lib/motion.js";

afterEach(() => vi.unstubAllGlobals());

it.each([
  [true, "auto"],
  [false, "smooth"],
])("reduced motion %s scrolls %s", (matches, behavior) => {
  vi.stubGlobal("window", { matchMedia: (q: string) => ({ matches: matches && q === "(prefers-reduced-motion: reduce)" }) });
  expect(reducedMotion()).toBe(matches);
  expect(scrollBehavior()).toBe(behavior);
});

it.each([
  [true, false],
  [false, undefined],
])("reduced motion %s: pans that Leaflet starts by itself get animate %s", (matches, animate) => {
  vi.stubGlobal("window", { matchMedia: () => ({ matches }) });
  const panBy = vi.fn(function (this: unknown) {
    return this;
  });
  const map = calmPans({ panBy } as unknown as Map);
  expect(map.panBy([80, 0], { noMoveStart: true })).toBe(map);
  expect(panBy).toHaveBeenCalledWith([80, 0], matches ? { noMoveStart: true, animate } : { noMoveStart: true });
});
