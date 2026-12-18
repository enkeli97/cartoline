import { MOTIF_NAMES, type MotifName } from "../../shared/trip.js";

/**
 * Curated place motifs, drawn on a 24×24 grid. "stroke" motifs are line
 * drawings (stroke = currentColor), "fill" motifs are solid shapes. Each one is
 * used as hero watermark, brand dot, postcard watermark and stamp.
 */
export type Motif = { name: MotifName; label: string; mode: "fill" | "stroke"; paths: string[] };

export const DEFAULT_MOTIF: MotifName = "compass";

export const MOTIFS: Record<MotifName, Motif> = {
  compass: {
    name: "compass",
    label: "Bussola",
    mode: "stroke",
    paths: [
      "M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z",
      "M15.6 8.4l-2.3 4.9-4.9 2.3 2.3-4.9z",
      "M12 .8v2.2 M12 21v2.2 M.8 12h2.2 M21 12h2.2",
    ],
  },
  shamrock: {
    name: "shamrock",
    label: "Trifoglio",
    mode: "fill",
    paths: [
      "M12 2C9.8 2 8 3.8 8 6c0 1.4.7 2.6 1.8 3.3C8.5 9.1 7.3 9 6 9c-2.2 0-4 1.8-4 4s1.8 4 4 4c1.6 0 3-.9 3.6-2.3-.2 2.4-.9 4.7-2.2 6.8l1.7 1c1.6-2.6 2.5-5.5 2.7-8.5.6 1.8 2.3 3 4.2 3 2.2 0 4-1.8 4-4s-1.8-4-4-4c-1.3 0-2.5.1-3.8.3C15.3 8.6 16 7.4 16 6c0-2.2-1.8-4-4-4z",
    ],
  },
  tower: {
    name: "tower",
    label: "Torre",
    mode: "stroke",
    paths: [
      "M12 1.5v3.5",
      "M8.3 21.5L12 5l3.7 16.5",
      "M6.3 21.5h11.4",
      "M10.9 9h2.2 M10.1 12.8h3.8",
      "M9.3 17.6c.8-1.2 1.7-1.8 2.7-1.8s1.9.6 2.7 1.8",
    ],
  },
  bridge: {
    name: "bridge",
    label: "Ponte",
    mode: "stroke",
    paths: [
      "M1.5 15h21",
      "M3 15c2.5-5 5.5-7.5 9-7.5s6.5 2.5 9 7.5",
      "M4.5 15v5.5 M19.5 15v5.5",
      "M8 10.2V15 M12 7.5V15 M16 10.2V15",
      "M1.5 20.5h3 M19.5 20.5h3 M9 20.5h6",
    ],
  },
  wave: {
    name: "wave",
    label: "Onda",
    mode: "stroke",
    paths: [
      "M2 7.5c1.7-1.6 3.3-1.6 5 0s3.3 1.6 5 0 3.3-1.6 5 0 3.3 1.6 5 0",
      "M2 12.5c1.7-1.6 3.3-1.6 5 0s3.3 1.6 5 0 3.3-1.6 5 0 3.3 1.6 5 0",
      "M2 17.5c1.7-1.6 3.3-1.6 5 0s3.3 1.6 5 0 3.3-1.6 5 0 3.3 1.6 5 0",
    ],
  },
  mountain: {
    name: "mountain",
    label: "Montagna",
    mode: "stroke",
    paths: ["M1.5 20.5L9 7l4.2 7 2.8-4 6.5 10.5z", "M6.3 11.8l1.5 1 1.3-1.2 1.4 1.3 1-.8"],
  },
  sun: {
    name: "sun",
    label: "Sole",
    mode: "stroke",
    paths: [
      "M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 1 0 0-9z",
      "M12 1.5v3 M12 19.5v3 M1.5 12h3 M19.5 12h3",
      "M4.6 4.6l2.1 2.1 M17.3 17.3l2.1 2.1 M4.6 19.4l2.1-2.1 M17.3 6.7l2.1-2.1",
    ],
  },
  castle: {
    name: "castle",
    label: "Castello",
    mode: "stroke",
    paths: [
      "M3 21.5V9h2.5v2H8V9h2.5v2h3V9H16v2h2.5V9H21v12.5z",
      "M10 21.5v-4a2 2 0 0 1 4 0v4",
      "M6.2 14.5h1.6 M16.2 14.5h1.6",
      "M12 11V3 M12 3l3.5 1.3L12 5.6",
    ],
  },
  tram: {
    name: "tram",
    label: "Tram",
    mode: "stroke",
    paths: [
      "M6.5 7.5h11A2.5 2.5 0 0 1 20 10v7a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17v-7a2.5 2.5 0 0 1 2.5-2.5z",
      "M6.5 10.3h4v3h-4z M13.5 10.3h4v3h-4z",
      "M4 15.6h16",
      "M12 7.5l3.5-5.5 M14 2h4",
      "M7.5 18.5v2.3 M16.5 18.5v2.3",
      "M2 21.5h20",
    ],
  },
  leaf: {
    name: "leaf",
    label: "Foglia",
    mode: "stroke",
    paths: [
      "M4.5 19.5C4.5 10.5 10.5 4 20 4c0 9.5-6.5 15.5-15.5 15.5z",
      "M4.5 19.5l9-9",
      "M9 15l.2-3.6 M11.6 12.4h3.6",
    ],
  },
  star: {
    name: "star",
    label: "Stella",
    mode: "stroke",
    paths: ["M12 2.8l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"],
  },
};

const KNOWN = new Set<string>(MOTIF_NAMES);

/** The motif called `name`, or the compass when it is missing or unknown. */
export function motifFor(name: string | null | undefined): Motif {
  return name && KNOWN.has(name) ? MOTIFS[name as MotifName] : MOTIFS[DEFAULT_MOTIF];
}
