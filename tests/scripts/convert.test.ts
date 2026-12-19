import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TripPlan } from "../../src/shared/trip.js";
import { dublinToPlan, extractAppData, htmlToMarkdown, htmlToPlain, parseTimeRange } from "../../scripts/import-dublino/convert.js";

describe("parseTimeRange", () => {
  it("parseTimeRange variants", () => {
    const range = (s: string, a: string, b: string) =>
      expect(parseTimeRange(s)).toEqual({ startTime: a, endTime: b, timeLabel: null });
    range("10:00 – 11:30", "10:00", "11:30");
    range("10:00-11:30", "10:00", "11:30");
    range("10:00 — 11:30", "10:00", "11:30");
    range("9:30 – 10:15", "09:30", "10:15");
    expect(parseTimeRange("Dalle 20:15")).toEqual({ startTime: "20:15", endTime: null, timeLabel: "Dalle 20:15" });
    expect(parseTimeRange("Sera")).toEqual({ startTime: null, endTime: null, timeLabel: "Sera" });
  });
});

describe("dublin conversion", () => {
  const html = readFileSync("legacy/dublino_26_antonio_francesca.html", "utf8");

  it("converts the real legacy page", () => {
    const plan = TripPlan.parse(dublinToPlan(extractAppData(html)));
    expect(plan.days.map((d) => d.stops.length)).toEqual([7, 8, 5]);
    const count = (k: string) => plan.guide.filter((g) => g.kind === k).length;
    expect([count("food"), count("art"), count("history"), count("glossary"), count("tip")]).toEqual([8, 6, 6, 6, 12]);
    expect(plan.bookings).toHaveLength(8);
    // The hotel has no check-in time: a day only, not a made-up midnight.
    expect(plan.bookings.find((b) => b.id === "hotel")!.startsAt).toBe("2026-12-10");
    const d14 = plan.days[0]!.stops.find((s) => s.id === "d1-4")!;
    expect(d14.places.map((p) => p.id)).toEqual(["d1-4-p1", "d1-4-p2", "d1-4-p3", "d1-4-p4"]);
    const d17 = plan.days[0]!.stops.find((s) => s.id === "d1-7")!;
    expect(d17).toMatchObject({ startTime: "20:15", endTime: null, timeLabel: "Dalle 20:15", bookingId: "gallaghers" });
  });

  it("gives Dublin its place-specific theme", () => {
    const plan = TripPlan.parse(dublinToPlan(extractAppData(html)));
    expect(plan.theme).toEqual({
      primary: "#1C4532",
      accent: "#B8860B",
      eyebrow: "Céad Míle Fáilte! · Editorial Irish Heritage",
      stripe: ["#169B62", "#FFFFFF", "#FF883E"],
      motif: "shamrock",
      displayFont: "fraunces",
      paper: "#FBF8F1",
    });
  });

  it("leaves no HTML tags or entities in any text and keeps bold as markdown", () => {
    const plan = dublinToPlan(extractAppData(html));
    const strings: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === "string") strings.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    walk(plan);
    expect(strings.filter((t) => /<\/?[a-z][^>]*>/i.test(t) || /&[a-z#0-9]+;/i.test(t))).toEqual([]);
    expect(plan.guide.some((g) => /\*\*[^*]+\*\*/.test(String(g.extra.where ?? "")))).toBe(true);
    expect(plan.guide.some((g) => String(g.extra.where ?? "").includes("O'Neill's Pub & Kitchen"))).toBe(true);
  });

  it("keeps the converted plan valid and plain-text fields free of markers", () => {
    const plan = dublinToPlan(extractAppData(html));
    expect(() => TripPlan.parse(plan)).not.toThrow();
    const plain = [
      plan.title,
      ...plan.days.flatMap((d) => [d.title, d.kicker, ...d.stops.map((s) => s.title)]),
      ...plan.bookings.map((b) => b.title),
      ...plan.guide.map((g) => g.title),
    ];
    expect(plain.filter((t) => t.includes("*"))).toEqual([]);
  });

  it("htmlToPlain/htmlToMarkdown handle markers, entities and stray <", () => {
    expect(htmlToPlain("<strong>A</strong> &amp; B&nbsp;&#8217;&#x2019;&hellip;")).toBe("A & B \u2019\u2019\u2026");
    expect(htmlToMarkdown("<strong>A</strong> <em>b</em><br>c &lt;5")).toBe("**A** *b*\nc <5");
    expect(htmlToMarkdown("a <5 min")).toBe("a <5 min");
  });

  it("extractAppData throws without the block", () => {
    expect(() => extractAppData("<html></html>")).toThrow("app-data block not found");
  });
});
