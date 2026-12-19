import { mount, unmount } from "svelte";
import { expect, it, vi } from "vitest";
import GuideHistory from "../../../src/web/views/GuideHistory.svelte";

const stop = {
  id: "s1", title: "Museo", startTime: null, endTime: null, timeLabel: null, summary: "", lat: 0, lng: 0,
  wiki: null, commons: null, badge: null, badgeType: "tag" as const, bookingId: null, places: [],
};
const day = { id: "d1", date: "2026-05-01", title: "Giorno 1", kicker: "", intro: "", gmapsUrl: null, stops: [stop] };

it("shows every link of a chapter, also when two point to the same stop", () => {
  const links = [
    { label: "Museo", view: "d1", id: "s1" },
    { label: "La sala grande", view: "d1", id: "s1" },
    { label: "Museo", view: "d1", id: "s1" },
    { label: "Tappa tolta", view: "d1", id: "gone" },
  ];
  const guide = [{ id: "g1", kind: "history" as const, title: "Le origini", category: null, body: "", wiki: null, commons: null, extra: { links } }];
  const onjump = vi.fn();
  const view = mount(GuideHistory, { target: document.body, props: { guide, days: [day], onjump } });
  const tags = [...document.querySelectorAll<HTMLButtonElement>(".jump-tag")];
  expect(tags.map((t) => t.textContent)).toEqual(["Museo →", "La sala grande →", "Museo →"]);
  tags[1]!.click();
  expect(onjump).toHaveBeenCalledWith("d1", "s1");
  unmount(view);
});
