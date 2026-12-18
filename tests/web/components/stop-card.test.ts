import { mount, unmount } from "svelte";
import { expect, it } from "vitest";
import StopCard from "../../../src/web/components/StopCard.svelte";

const stop = {
  id: "s1", title: "Museo", startTime: null, endTime: null, timeLabel: null, summary: "", lat: 0, lng: 0,
  wiki: null, commons: null, badge: null, badgeType: "tag" as const, bookingId: null, places: [],
};

it.each([[true, "true"], [false, null]])("open %s beside the list: the title button has aria-current %s", (open, current) => {
  const card = mount(StopCard, { target: document.body, props: { stop, index: 0, done: false, open, onopen() {}, ontoggle() {} } });
  expect(document.querySelector(".stop-open")!.getAttribute("aria-current")).toBe(current);
  unmount(card);
});
