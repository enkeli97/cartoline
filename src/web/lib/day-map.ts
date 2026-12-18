/** How the day map is presented. */
export type MapMode = "panel" | "compact" | "full";

/**
 * Map mode for the day view: beside the list from 900 px (desktop aside or tablet landscape
 * column), otherwise a compact strip that the user can expand to full screen.
 */
export function dayMapMode(wide: boolean, expanded: boolean): MapMode {
  if (wide) return "panel";
  return expanded ? "full" : "compact";
}

/**
 * What a marker click does: next to the list it points at the card (scroll and pulse);
 * on the phone, where the list is not beside the map, it opens the stop detail.
 * While the stops are being reordered it does nothing.
 */
export function markerAction(mode: MapMode, reordering = false): "pulse" | "open" | "none" {
  if (reordering) return "none";
  return mode === "panel" ? "pulse" : "open";
}
