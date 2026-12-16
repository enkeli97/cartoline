import { describe, expect, test } from "vitest";
import { TripPlan } from "../../src/shared/trip.js";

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

  test("rejects bookingId that matches no booking", () => {
    const p = plan();
    stop(p).bookingId = "nope";
    expect(TripPlan.safeParse(p).success).toBe(false);
  });
});
