import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { closeDb, openDb } from "../src/server/db/index.js";
import { loadPlan } from "../src/server/trips/plan-store.js";
import { createTrip } from "../src/server/trips/revisions.js";
import { listUsers } from "../src/server/users.js";
import type { Place, Stop, TripPlan } from "../src/shared/trip.js";

/**
 * A small Lisbon test trip whose theme contrasts with Dublin's (tram motif,
 * yellow/blue stripe, Playfair headings, cool paper). Used for the visual
 * check of per-trip themes; not real travel content.
 */
// Fixed id on purpose: this is a test fixture, a deliberate exception to the
// `<trip-slug>-<random>` rule for server-generated ids, so reruns stay idempotent.
const ID = "lisbona-2027";

function place(id: string, name: string, wiki: string | null, text: Partial<Place> = {}): Place {
  return {
    id: `${ID}-${id}`, name, wiki, commons: null,
    history: "", observe: "", curiosity: "", tips: "", ...text,
  };
}

function stop(id: string, s: Partial<Stop> & Pick<Stop, "title" | "lat" | "lng">): Stop {
  return {
    id: `${ID}-${id}`, startTime: null, endTime: null, timeLabel: null, summary: "", wiki: null, commons: null,
    badge: null, badgeType: "tag", bookingId: null, places: [], ...s,
  };
}

export function lisbonPlan(): TripPlan {
  return {
    id: ID,
    slug: ID,
    title: "Lisbona '27",
    destination: "Lisbona, Portogallo",
    startDate: "2027-04-22",
    endDate: "2027-04-25",
    status: "planned",
    intro: "22 – 25 Aprile 2027 · Alfama, Belém e il tram 28",
    timezone: "Europe/Lisbon",
    theme: {
      primary: "#1D4E89",
      accent: "#E8A900",
      eyebrow: "Olá, Lisboa! · Azulejos, fado e tram gialli",
      stripe: ["#F2B705", "#1D4E89", "#FFFFFF", "#1D4E89"],
      motif: "tram",
      displayFont: "playfair",
      paper: "#F2F5F8",
    },
    homeBase: { name: "Casa in Alfama", lat: 38.7118, lng: -9.1303 },
    days: [
      {
        id: `${ID}-d1`,
        date: "2027-04-22",
        title: "Alfama & il tram 28",
        kicker: "Giorno 1 · Colline e miradouros",
        intro: "Arrivo, valigie a casa e subito su per le **colline** con il tram giallo.",
        gmapsUrl: null,
        stops: [
          stop("d1-1", {
            title: "Tram 28 da Martim Moniz", startTime: "10:00", endTime: "11:00", lat: 38.7163, lng: -9.1356,
            summary: "Il percorso classico: sali al capolinea per trovare posto a sedere.",
            wiki: "Lisbon_tramway_line_28", badge: "Tram", badgeType: "tag",
          }),
          stop("d1-2", {
            title: "Castelo de São Jorge", startTime: "11:15", endTime: "13:00", lat: 38.7139, lng: -9.1335,
            summary: "Mura moresche e la vista più ampia sulla città.", wiki: "São_Jorge_Castle",
            badge: "Prenotato", badgeType: "booked", bookingId: `${ID}-castelo`,
            places: [
              place("d1-2-p1", "Mura e torri", "São_Jorge_Castle", {
                history: "Fortezza moresca dell'XI secolo, conquistata nel 1147.",
                observe: "Il camminamento sulle mura verso il Tago.",
              }),
              place("d1-2-p2", "Miradouro do castelo", null, { tips: "Al tramonto c'è folla: arriva presto." }),
            ],
          }),
          stop("d1-3", {
            title: "Miradouro de Santa Luzia", timeLabel: "Pomeriggio", lat: 38.7116, lng: -9.1305,
            summary: "Azulejos e buganvillee sopra i tetti di Alfama.", wiki: "Miradouro_de_Santa_Luzia",
          }),
        ],
      },
      {
        id: `${ID}-d2`,
        date: "2027-04-23",
        title: "Belém",
        kicker: "Giorno 2 · Scoperte e pastéis",
        intro: "Lungo il fiume verso ovest, dove partivano le caravelle.",
        gmapsUrl: null,
        stops: [
          stop("d2-1", {
            title: "Mosteiro dos Jerónimos", startTime: "10:00", endTime: "11:30", lat: 38.6979, lng: -9.2068,
            summary: "Il manuelino al suo massimo.", wiki: "Jerónimos_Monastery", badge: "Su prenotazione", badgeType: "walkin",
          }),
          stop("d2-2", {
            title: "Pastéis de Belém", startTime: "11:45", endTime: "12:15", lat: 38.6975, lng: -9.2032,
            summary: "Fila lunga ma veloce; mangiali caldi con cannella.", wiki: "Pastel_de_nata",
          }),
          stop("d2-3", {
            title: "Torre de Belém", startTime: "12:45", endTime: null, lat: 38.6916, lng: -9.216,
            summary: "Simbolo della città sul Tago.", wiki: "Belém_Tower",
          }),
        ],
      },
    ],
    guide: [
      {
        id: `${ID}-g-nata`, kind: "food", title: "Pastel de nata", category: "Dolci",
        body: "Sfoglia croccante e crema all'uovo, nato nel monastero di Belém.",
        wiki: "Pastel_de_nata", commons: null, extra: { where: "**Pastéis de Belém**, Rua de Belém 84" },
      },
      {
        id: `${ID}-g-tram`, kind: "tip", title: "Viva Viagem", category: "Trasporti",
        body: "Carica la tessera a zapping: vale su tram, metro e ascensori.",
        wiki: null, commons: null, extra: {},
      },
    ],
    bookings: [
      {
        id: `${ID}-castelo`, kind: "ticket", title: "Castelo de São Jorge", startsAt: "2027-04-22T11:15", endsAt: null,
        status: "booked", details: "Biglietti online, QR sul telefono.", planB: null,
      },
    ],
  };
}

/** Creates the demo trip if missing. Users are not touched (import Dublin first). */
export function runDemoLisbona(opts: { dbPath: string }): { tripId: string; created: boolean } {
  const db = openDb(opts.dbPath);
  try {
    if (loadPlan(db, ID)) return { tripId: ID, created: false };
    if (!listUsers(db).some((u) => u.id === "antonio")) {
      throw new Error('Manca l\'utente "antonio" in questo database: importa prima Dublino (npm run import:dublino -- --db <percorso>).');
    }
    createTrip(db, "antonio", "Viaggio di prova Lisbona", lisbonPlan());
    return { tripId: ID, created: true };
  } finally {
    closeDb(db);
  }
}

/**
 * The database to write the fixture into. Only an explicit `--db` counts:
 * CARTOLINE_DB is ignored on purpose so the fake trip never lands in the real DB,
 * and production is refused outright.
 */
export function demoDbPath(values: { db?: string }, env: NodeJS.ProcessEnv): string {
  if (env.NODE_ENV === "production") {
    throw new Error("Il viaggio di prova non si crea in produzione (NODE_ENV=production).");
  }
  if (!values.db) {
    throw new Error("Indica un database di prova con --db <percorso> (CARTOLINE_DB viene ignorata di proposito).");
  }
  return values.db;
}

function cli(): void {
  const { values } = parseArgs({ options: { db: { type: "string" } } });
  try {
    const { tripId, created } = runDemoLisbona({ dbPath: demoDbPath(values, process.env) });
    console.log(created ? `Creato ${tripId}` : `${tripId} già presente, nulla da fare`);
  } catch (e) {
    console.error(`Errore: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli();
