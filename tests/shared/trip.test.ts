import { describe, expect, test } from "vitest";
import { DISPLAY_FONTS, MOTIF_NAMES, TripPlan, TripPlanBase } from "../../src/shared/trip.js";

function plan(): any {
  return {
    id: "t1",
    slug: "dublino-26",
    title: "Dublino",
    destination: "Dublino",
    startDate: "2026-05-01",
    endDate: "2026-05-04",
    status: "planned",
    intro: "",
    timezone: "Europe/Dublin",
    theme: { primary: "#112233", accent: "#aabbcc", eyebrow: "Viaggio" },
    homeBase: null,
    days: [
      {
        id: "d1",
        date: "2026-05-01",
        title: "Giorno 1",
        kicker: "",
        intro: "",
        gmapsUrl: null,
        stops: [
          {
            id: "d1-1",
            startTime: "10:00",
            endTime: "11:30",
            timeLabel: null,
            title: "Trinity College",
            summary: "",
            lat: 53.34,
            lng: -6.25,
            wiki: null,
            commons: null,
            badge: null,
            badgeType: "tag",
            bookingId: null,
            places: [
              {
                id: "p1",
                name: "Book of Kells",
                wiki: null,
                commons: null,
                history: "",
                observe: "",
                curiosity: "",
                tips: "",
              },
            ],
          },
        ],
      },
    ],
    guide: [],
    bookings: [],
  };
}

const stop = (p: any) => p.days[0].stops[0];

describe("TripPlan", () => {
  test("accepts a minimal valid plan", () => {
    expect(TripPlan.safeParse(plan()).success).toBe(true);
  });

  test("rejects bad times", () => {
    for (const t of ["25:00", "9:30"]) {
      const p = plan();
      stop(p).startTime = t;
      expect(TripPlan.safeParse(p).success).toBe(false);
    }
  });

  test("rejects end before start, accepts equal", () => {
    const p = plan();
    stop(p).startTime = "12:00";
    stop(p).endTime = "11:00";
    expect(TripPlan.safeParse(p).success).toBe(false);
    stop(p).endTime = "12:00";
    expect(TripPlan.safeParse(p).success).toBe(true);
  });

  test("rejects endDate before startDate", () => {
    const p = plan();
    p.endDate = "2026-04-30";
    expect(TripPlan.safeParse(p).success).toBe(false);
  });

  test("rejects duplicate ids", () => {
    const place = (id: string) => ({ ...stop(plan()).places[0], id });
    const guide = (id: string) => ({
      id, kind: "tip", title: "t", category: null, body: "", wiki: null, commons: null, extra: {},
    });
    const booking = (id: string) => ({
      id, kind: "other", title: "b", startsAt: null, endsAt: null, status: "todo", details: "", planB: null,
    });
    const mutations: Array<(p: any) => void> = [
      (p) => p.days[0].stops.push({ ...stop(p), places: [] }),
      (p) => stop(p).places.push(place("p1")),
      (p) => p.days.push({ ...p.days[0], stops: [] }),
      (p) => p.guide.push(guide("g"), guide("g")),
      (p) => p.bookings.push(booking("b"), booking("b")),
    ];
    for (const m of mutations) {
      const p = plan();
      m(p);
      expect(TripPlan.safeParse(p).success).toBe(false);
    }
  });

  test("booking dates are a day, a day with a time, or null", () => {
    const withDates = (startsAt: unknown, endsAt: unknown) => {
      const p = plan();
      p.bookings.push({ id: "b", kind: "lodging", title: "b", startsAt, endsAt, status: "todo", details: "", planB: null });
      return TripPlan.safeParse(p);
    };
    for (const ok of ["2026-12-10", "2026-12-10T00:00", "2026-12-10T15:00", null]) {
      expect(withDates(ok, ok).data?.bookings[0], String(ok)).toMatchObject({ startsAt: ok, endsAt: ok });
    }
    for (const bad of ["", "2026-13-10", "2026-12-10T", "2026-12-10T24:00", "2026-12-10 15:00", "2026-12-10T15:00:00"]) {
      expect(withDates(bad, null).success, bad).toBe(false);
      expect(withDates(null, bad).success, bad).toBe(false);
    }
  });

  test("gmapsUrl is null or an http(s) URL", () => {
    const withUrl = (gmapsUrl: unknown) => {
      const p = plan();
      p.days[0].gmapsUrl = gmapsUrl;
      return TripPlan.safeParse(p);
    };
    for (const ok of [null, "https://maps.app.goo.gl/x", "http://example.com/a?b=c", "HTTPS://example.com"]) {
      expect(withUrl(ok).success, String(ok)).toBe(true);
    }
    for (const bad of ["", "javascript:alert(1)", " https://example.com", "https://", "data:text/html,x", "//example.com", "javascript:x\nhttps://example.com"]) {
      const r = withUrl(bad);
      expect(r.success, bad).toBe(false);
      expect(r.error!.issues[0]!.message).toBe("Sono ammessi solo indirizzi http(s)://");
    }
    expect(withUrl(`https://example.com/${"a".repeat(2000)}`).success).toBe(false);
  });

  test("theme.eyebrow is at most 200 characters", () => {
    const p = plan();
    p.theme.eyebrow = "a".repeat(200);
    expect(TripPlan.safeParse(p).success).toBe(true);
    p.theme.eyebrow += "a";
    expect(TripPlan.safeParse(p).success).toBe(false);
  });

  test("rejects bookingId that matches no booking", () => {
    const p = plan();
    stop(p).bookingId = "nope";
    expect(TripPlan.safeParse(p).success).toBe(false);
  });
});

describe("TripPlan theme", () => {
  test("an old-shape theme (primary/accent/eyebrow only) still parses unchanged", () => {
    const parsed = TripPlan.parse(plan());
    expect(parsed.theme).toEqual({ primary: "#112233", accent: "#aabbcc", eyebrow: "Viaggio" });
  });

  test("accepts the optional place-specific fields", () => {
    const p = plan();
    p.theme = {
      ...p.theme,
      stripe: ["#169B62", "#FFFFFF", "#FF883E"],
      motif: "shamrock",
      displayFont: "fraunces",
      paper: "#FBF8F1",
    };
    expect(TripPlan.parse(p).theme).toEqual(p.theme);
  });

  test("accepts every curated motif and display font", () => {
    for (const motif of MOTIF_NAMES) {
      const p = plan();
      p.theme.motif = motif;
      expect(TripPlan.safeParse(p).success).toBe(true);
    }
    for (const displayFont of DISPLAY_FONTS) {
      const p = plan();
      p.theme.displayFont = displayFont;
      expect(TripPlan.safeParse(p).success).toBe(true);
    }
    expect(MOTIF_NAMES).toEqual(
      expect.arrayContaining(["shamrock", "tower", "bridge", "wave", "mountain", "sun", "castle", "tram", "leaf", "star", "compass"]),
    );
    expect([...DISPLAY_FONTS].sort()).toEqual(["archivo", "cormorant", "dm-serif", "fraunces", "playfair", "space-grotesk"]);
  });

  test("rejects bad theme values", () => {
    const bad: Array<(t: any) => void> = [
      (t) => (t.stripe = ["#111111"]),
      (t) => (t.stripe = ["#111111", "#222222", "#333333", "#444444", "#555555", "#666666"]),
      (t) => (t.stripe = ["#111111", "red"]),
      (t) => (t.motif = "unicorn"),
      (t) => (t.displayFont = "comic-sans"),
      (t) => (t.paper = "#fff"),
    ];
    for (const mutate of bad) {
      const p = plan();
      mutate(p.theme);
      expect(TripPlan.safeParse(p).success).toBe(false);
    }
  });

  test("motif and font lists are append-only: every released name stays", () => {
    // Stored trips and revision snapshots are parsed with these enums: dropping
    // a name would make them unloadable. Add names, never remove them.
    expect(MOTIF_NAMES).toEqual(
      expect.arrayContaining(["compass", "shamrock", "tower", "bridge", "wave", "mountain", "sun", "castle", "tram", "leaf", "star"]),
    );
    expect(DISPLAY_FONTS).toEqual(
      expect.arrayContaining(["fraunces", "playfair", "cormorant", "dm-serif", "space-grotesk", "archivo"]),
    );
  });

  test("theme stays a field of TripPlanBase", () => {
    expect(TripPlanBase.shape.theme.safeParse({ primary: "#112233", accent: "#aabbcc", eyebrow: "" }).success).toBe(true);
  });
});
