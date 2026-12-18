/**
 * The system asks for less motion. CSS animations and transitions stop by themselves (base.css);
 * motion started by a script (smooth scrolling, Leaflet pans) has to ask here.
 */
export const reducedMotion = (): boolean => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const scrollBehavior = (): ScrollBehavior => (reducedMotion() ? "auto" : "smooth");
