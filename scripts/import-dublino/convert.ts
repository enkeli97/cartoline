import type { Booking, GuideEntry, Stop, TripPlan } from "../../src/shared/trip.js";

type LegacyPlace = {
  name: string;
  wiki?: string | null;
  commons?: string | null;
  history: string;
  observe: string;
  curiosity: string;
  tips: string;
};
type LegacyStop = {
  id: string;
  time: string;
  badge?: string | null;
  badgeType: "booked" | "walkin" | "tag";
  title: string;
  lat: number;
  lng: number;
  wiki?: string | null;
  commons?: string | null;
  summary: string;
  places: LegacyPlace[];
};
type LegacyDay = { kicker: string; title: string; intro: string; gmaps?: string | null; stops: LegacyStop[] };

export type DublinData = {
  hotel: { name: string; lat: number; lng: number };
  days: { day1: LegacyDay; day2: LegacyDay; day3: LegacyDay };
  food: { cat: string; title: string; wiki?: string | null; commons?: string | null; desc: string; where: string }[];
  art: { artist: string; title: string; wiki?: string | null; commons?: string | null; desc: string }[];
  history: {
    era: string;
    title: string;
    text: string;
    links: { label: string; view: string; id: string }[];
  }[];
  glossary: [string, string][];
  tips: { cat: string; title: string; text: string }[];
};

export function extractAppData(html: string): DublinData {
  const m = html.match(/<script id="app-data" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m || m[1] === undefined) throw new Error("app-data block not found");
  return JSON.parse(m[1]) as DublinData;
}

const pad = (t: string) => t.padStart(5, "0");

export function parseTimeRange(text: string): {
  startTime: string | null;
  endTime: string | null;
  timeLabel: string | null;
} {
  const range = text.trim().match(/^(\d{1,2}:\d{2})\s*[–—-]\s*(\d{1,2}:\d{2})$/);
  if (range) return { startTime: pad(range[1]!), endTime: pad(range[2]!), timeLabel: null };
  const from = text.trim().match(/^Dalle\s+(\d{1,2}:\d{2})$/i);
  if (from) return { startTime: pad(from[1]!), endTime: null, timeLabel: text };
  return { startTime: null, endTime: null, timeLabel: text };
}

// Stops that have a booking (legacy "Info & Prenotazioni" section).
const STOP_BOOKING: Record<string, string> = {
  "d1-1": "kilmainham",
  "d1-5": "guinness",
  "d1-7": "gallaghers",
  "d2-7": "book-of-kells",
  "d2-8": "hairy-lemon",
  "d3-5": "volo-rientro",
};

// Texts copied from renderInfo() in the legacy page, HTML tags stripped.
const BOOKINGS: Booking[] = [
  {
    id: "hotel",
    kind: "lodging",
    title: "Drury Court Hotel",
    startsAt: "2026-12-10T00:00",
    endsAt: "2026-12-12T18:15",
    status: "booked",
    details:
      "Dublin 2, a 2 minuti a piedi da Grafton Street, George's Street Arcade e The Hairy Lemon. Deposito bagagli disponibile sabato mattina dopo il check-out.",
    planB: null,
  },
  {
    id: "pass-24h",
    kind: "transport",
    title: "Pass Trasporti 24h",
    startsAt: null,
    endsAt: "2026-12-10T20:00",
    status: "booked",
    details:
      "Valido fino a Giovedì 10 Dicembre ore 20:00 su bus e Luas (usato per Kilmainham, Collins Barracks, Docklands, Guinness e rientro serale).",
    planB: null,
  },
  {
    id: "volo-rientro",
    kind: "flight",
    title: "Volo di rientro",
    startsAt: "2026-12-12T21:00",
    endsAt: null,
    status: "booked",
    details:
      "Ritiro bagagli al Drury Court Hotel tra le 17:45 e le 18:15; partenza dal centro tra le 18:15 e le 18:30 (Dublin Express / Aircoach da Dame St o O'Connell St, oppure taxi: 30–40 min).",
    planB: null,
  },
  {
    id: "kilmainham",
    kind: "ticket",
    title: "Kilmainham Gaol",
    startsAt: "2026-12-10T10:00",
    endsAt: null,
    status: "booked",
    details: "Visita guidata alla prigione storica. Partenza dall'hotel verso le 09:15 in bus da Dame Street.",
    planB: null,
  },
  {
    id: "guinness",
    kind: "ticket",
    title: "Guinness Storehouse",
    startsAt: "2026-12-10T16:30",
    endsAt: null,
    status: "booked",
    details: "Raggiungibile in Luas Red Line fino a fermata James's.",
    planB: null,
  },
  {
    id: "gallaghers",
    kind: "restaurant",
    title: "Gallagher's Boxty House",
    startsAt: "2026-12-10T20:15",
    endsAt: null,
    status: "booked",
    details: "20-21 Temple Bar. Boxty tradizionale nel cuore di Temple Bar.",
    planB: null,
  },
  {
    id: "book-of-kells",
    kind: "ticket",
    title: "The Book of Kells Experience",
    startsAt: "2026-12-11T16:00",
    endsAt: null,
    status: "booked",
    details: "Trinity College Dublin: manoscritto miniato e Long Room della Old Library.",
    planB: null,
  },
  {
    id: "hairy-lemon",
    kind: "restaurant",
    title: "The Hairy Lemon",
    startsAt: "2026-12-11T19:00",
    endsAt: "2026-12-11T20:00",
    status: "walkin",
    details:
      "Stephen Street Lower (a 2 min dall'hotel). Nessuna prenotazione sotto le 10 persone; cucina aperta 12:00–22:00. Piano B a 3 min: The Stag's Head (Dame Court) o O'Neill's (Suffolk St).",
    planB: "The Stag's Head o O'Neill's",
  },
];

function convertStop(s: LegacyStop): Stop {
  return {
    id: s.id,
    ...parseTimeRange(s.time),
    title: s.title,
    summary: s.summary,
    lat: s.lat,
    lng: s.lng,
    wiki: s.wiki ?? null,
    commons: s.commons ?? null,
    badge: s.badge ?? null,
    badgeType: s.badgeType,
    bookingId: STOP_BOOKING[s.id] ?? null,
    places: s.places.map((p, i) => ({
      id: `${s.id}-p${i + 1}`,
      name: p.name,
      wiki: p.wiki ?? null,
      commons: p.commons ?? null,
      history: p.history,
      observe: p.observe,
      curiosity: p.curiosity,
      tips: p.tips,
    })),
  };
}

function buildGuide(data: DublinData): GuideEntry[] {
  const out: GuideEntry[] = [];
  data.food.forEach((f, i) =>
    out.push({
      id: `food-${i + 1}`,
      kind: "food",
      title: f.title,
      category: f.cat,
      body: f.desc,
      wiki: f.wiki ?? null,
      commons: f.commons ?? null,
      extra: { where: f.where },
    }),
  );
  data.art.forEach((a, i) =>
    out.push({
      id: `art-${i + 1}`,
      kind: "art",
      title: a.title,
      category: null,
      body: a.desc,
      wiki: a.wiki ?? null,
      commons: a.commons ?? null,
      extra: { artist: a.artist },
    }),
  );
  data.history.forEach((h, i) =>
    out.push({
      id: `history-${i + 1}`,
      kind: "history",
      title: h.title,
      category: h.era,
      body: h.text,
      wiki: null,
      commons: null,
      extra: { links: h.links },
    }),
  );
  data.glossary.forEach(([term, def], i) =>
    out.push({
      id: `glossary-${i + 1}`,
      kind: "glossary",
      title: term,
      category: null,
      body: def,
      wiki: null,
      commons: null,
      extra: {},
    }),
  );
  data.tips.forEach((t, i) =>
    out.push({
      id: `tip-${i + 1}`,
      kind: "tip",
      title: t.title,
      category: t.cat,
      body: t.text,
      wiki: null,
      commons: null,
      extra: {},
    }),
  );
  return out;
}

const NAMED: Record<string, string> = {
  nbsp: " ", rsquo: "\u2019", lsquo: "\u2018", ldquo: "\u201C", rdquo: "\u201D",
  hellip: "\u2026", ndash: "\u2013", mdash: "\u2014", quot: '"', lt: "<", gt: ">",
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (m, h: string) => safeChar(parseInt(h, 16), m))
    .replace(/&#(\d+);/g, (m, d: string) => safeChar(parseInt(d, 10), m))
    .replace(/&([a-z]+);/gi, (m, n: string) => NAMED[n.toLowerCase()] ?? m)
    .replace(/&amp;/g, "&");
}
const safeChar = (cp: number, fallback: string) => (cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : fallback);

const TAG = /<\/?[a-z][^>]*>/gi;

/** Legacy inline HTML -> minimal markdown (**bold**, *italic*, newlines); other tags dropped, entities decoded. */
export function htmlToMarkdown(text: string): string {
  return decodeEntities(
    text
      .replace(/<strong>([\s\S]*?)<\/strong>/gi, "**$1**")
      .replace(/<em>([\s\S]*?)<\/em>/gi, "*$1*")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(TAG, ""),
  );
}

/** Legacy HTML -> plain text: all tags dropped, no markers, entities decoded. */
export function htmlToPlain(text: string): string {
  return decodeEntities(text.replace(/<br\s*\/?>/gi, " ").replace(TAG, ""));
}

// Fields rendered through renderRichText in the web app; every other string is plain text.
const RICH_KEYS = new Set(["body", "where", "details", "planB", "intro", "summary", "history", "observe", "curiosity", "tips"]);

function deepText<T>(v: T, rich = false): T {
  if (typeof v === "string") return (rich ? htmlToMarkdown(v) : htmlToPlain(v)) as T;
  if (Array.isArray(v)) return v.map((x) => deepText(x, rich)) as T;
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, deepText(x, RICH_KEYS.has(k))])) as T;
  }
  return v;
}

export function dublinToPlan(data: DublinData): TripPlan {
  return deepText(buildPlan(data));
}

function buildPlan(data: DublinData): TripPlan {
  const dayKeys = [
    ["day1", "2026-12-10"],
    ["day2", "2026-12-11"],
    ["day3", "2026-12-12"],
  ] as const;
  return {
    id: "dublino-2026",
    slug: "dublino-2026",
    title: "Dublino '26",
    destination: "Dublino, Irlanda",
    startDate: "2026-12-10",
    endDate: "2026-12-12",
    status: "done",
    intro: "10 – 12 Dicembre 2026 · Drury Court Hotel (Dublin 2)",
    timezone: "Europe/Dublin",
    theme: {
      primary: "#1C4532",
      accent: "#B8860B",
      eyebrow: "Céad Míle Fáilte! · Editorial Irish Heritage",
      stripe: ["#169B62", "#FFFFFF", "#FF883E"],
      motif: "shamrock",
      displayFont: "fraunces",
      paper: "#FBF8F1",
    },
    homeBase: data.hotel,
    days: dayKeys.map(([key, date]) => {
      const d = data.days[key];
      return {
        id: key,
        date,
        title: d.title,
        kicker: d.kicker,
        intro: d.intro,
        gmapsUrl: d.gmaps ?? null,
        stops: d.stops.map(convertStop),
      };
    }),
    guide: buildGuide(data),
    bookings: BOOKINGS,
  };
}
