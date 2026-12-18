/** Stroke icons (24×24 viewBox) used by the navigation, the day header and the map tools. */
export const ICONS = {
  close: ["M6 6l12 12M18 6L6 18"],
  left: ["M15 5l-7 7 7 7"],
  right: ["M9 5l7 7-7 7"],
  edit: ["M4 20h4L19 9l-4-4L4 16v4z", "M13.5 6.5l4 4"],
  sun: ["M12 8a4 4 0 100 8 4 4 0 000-8z", "M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"],
  cal: ["M6 5h12a2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V7a2 2 0 012-2z", "M4 10h16M9 3v4M15 3v4"],
  book: ["M5 4h10a4 4 0 014 4v12H9a4 4 0 01-4-4V4zM5 16a4 4 0 014-4h10"],
  more: ["M5 10.4a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2zM12 10.4a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2zM19 10.4a1.6 1.6 0 100 3.2 1.6 1.6 0 000-3.2z"],
  info: ["M12 3a9 9 0 100 18 9 9 0 000-18z", "M12 11v6M12 7.5v.5"],
  diary: ["M6 3h11a2 2 0 012 2v16H8a2 2 0 01-2-2V3zM6 7H4M6 12H4M6 17H4"],
  undo: ["M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-3"],
  home: ["M4 11l8-7 8 7v9H4zM10 20v-6h4v6"],
  fork: ["M7 3v7a2 2 0 002 2v9M11 3v7a2 2 0 01-2 2M16 21V3c-2 2-3 5-3 8h3"],
  palette: ["M12 3a9 9 0 100 18c1.6 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 003-3c0-5-4-11-8-11z", "M8 10a1 1 0 100 2 1 1 0 000-2zM12 6.5a1 1 0 100 2 1 1 0 000-2zM16 9a1 1 0 100 2 1 1 0 000-2z"],
  column: ["M4 8l8-4 8 4M6 10v8M10 10v8M14 10v8M18 10v8M4 20h16"],
  center: ["M12 8.8a3.2 3.2 0 100 6.4 3.2 3.2 0 000-6.4z", "M12 2v4M12 18v4M2 12h4M18 12h4"],
  locate: ["M3 11l18-8-8 18-2-8-8-2z"],
  expand: ["M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"],
  route: ["M6 17a2 2 0 100 4 2 2 0 000-4zM18 3a2 2 0 100 4 2 2 0 000-4z", "M8 19h7a3 3 0 000-6H9a3 3 0 010-6h7"],
  sort: ["M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3"],
  grip: ["M9 6v.01M15 6v.01M9 12v.01M15 12v.01M9 18v.01M15 18v.01"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  bulb: ["M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z"],
} as const satisfies Record<string, readonly string[]>;

export type IconName = keyof typeof ICONS;

/** Icon of each navigation destination (sections and the home link). */
export const NAV_ICONS: Record<string, IconName> = {
  food: "fork",
  art: "palette",
  history: "column",
  tips: "bulb",
  info: "info",
  diary: "diary",
  "history-log": "undo",
  home: "home",
};
