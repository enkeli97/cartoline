import type { Map, PanOptions } from "leaflet";

/**
 * The system asks for less motion. CSS animations and transitions stop by themselves (base.css);
 * motion started by a script (smooth scrolling, Leaflet pans) has to ask here.
 */
export const reducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? "auto" : "smooth");

/**
 * Every Leaflet pan ends in `panBy`, also the ones it starts by itself with no option to stop them
 * (arrow keys, a marker that gets the focus out of view, a popup near the edge).
 */
export function calmPans(map: Map): Map {
  const panBy = map.panBy;
  map.panBy = (offset, options?: PanOptions) => panBy.call(map, offset, reducedMotion() ? { ...options, animate: false } : options);
  return map;
}
