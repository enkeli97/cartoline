import { describe, expect, it } from "vitest";
import { categories, groupGuide, showFilters, validFilter } from "../../src/web/lib/guide.js";
import type { GuideEntry } from "../../src/shared/trip.js";

const e = (id: string, kind: GuideEntry["kind"], category: string | null): GuideEntry => ({
  id,
  kind,
  title: id,
  category,
  body: "",
  wiki: null,
  commons: null,
  extra: {},
});

describe("guide", () => {
  const guide = [e("f1", "food", "Dolci"), e("t1", "tip", "Pub"), e("f2", "food", "Piatti"), e("f3", "food", "Dolci")];

  it("groupGuide returns empty groups", () => {
    expect(groupGuide(guide, "art")).toEqual([]);
    expect(groupGuide([], "food")).toEqual([]);
  });
  it("groupGuide filters by kind in order", () => {
    expect(groupGuide(guide, "food").map((x) => x.id)).toEqual(["f1", "f2", "f3"]);
  });
  it("categories keeps first-seen order", () => {
    expect(categories(groupGuide(guide, "food"))).toEqual(["Tutti", "Dolci", "Piatti"]);
    expect(categories([])).toEqual(["Tutti"]);
  });
  it("an entry whose category is «Tutti» does not repeat the chip", () => {
    expect(categories([e("f1", "food", "Tutti"), e("f2", "food", "Dolci")])).toEqual(["Tutti", "Dolci"]);
  });
});

describe("validFilter", () => {
  it("keeps an existing category", () => {
    expect(validFilter("Dolci", ["Tutti", "Dolci"])).toBe("Dolci");
  });
  it("falls back to Tutti when the category is gone", () => {
    expect(validFilter("Dolci", ["Tutti", "Pesce"])).toBe("Tutti");
  });
});

describe("showFilters", () => {
  it("shows filters only with more than one real category", () => {
    expect(showFilters(["Tutti"])).toBe(false);
    expect(showFilters(["Tutti", "Pub"])).toBe(false);
    expect(showFilters(["Tutti", "Pub", "Dolci"])).toBe(true);
  });
});
