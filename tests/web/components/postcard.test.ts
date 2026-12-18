import { mount, unmount, type ComponentProps } from "svelte";
import { afterEach, expect, it } from "vitest";
import Postcard from "../../../src/web/components/Postcard.svelte";

const trip = {
  id: "t1", slug: "t1", title: "Islanda", destination: "Reykjavík", startDate: "2027-01-01", endDate: "2027-01-03", status: "planned",
  theme: { primary: "#224466", accent: "#cc8800", eyebrow: "Ghiaccio e fuoco" },
} as ComponentProps<typeof Postcard>["trip"];

let card: Record<string, unknown>;
function show(props: Omit<ComponentProps<typeof Postcard>, "trip">) {
  card = mount(Postcard, { target: document.body, props: { trip, ...props } });
  return document.querySelector("a")!;
}
afterEach(() => unmount(card));

it("only the large postcard of the trip under way opens on today", () => {
  expect(show({ kind: "ongoing", large: true }).getAttribute("href")).toBe("#/trip/t1/today");
});
it.each([
  { kind: "ongoing" },
  { kind: "planned", large: true },
  { kind: "done" },
  { kind: "idea" },
] as const)("%o opens on Info", (props) => {
  expect(show(props).getAttribute("href")).toBe("#/trip/t1/info");
});

it("reads badge, eyebrow, dates, title and destination in this order", () => {
  const a = show({ kind: "planned", large: true, badge: "Tra 5 giorni" });
  expect(a.textContent!.replace(/\s+/g, " ").trim()).toBe("Tra 5 giorni Ghiaccio e fuoco 1 – 3 gen 2027 Islanda Reykjavík");
});
it("an idea has no dates yet, and a small postcard no eyebrow", () => {
  const text = show({ kind: "idea" }).textContent!;
  expect(text).toContain("Date da decidere");
  expect(text).not.toContain("2027");
  expect(text).not.toContain("Ghiaccio e fuoco");
});

it("only a past postcard is postmarked, only an idea has an empty stamp, and neither is read aloud", () => {
  /** What a screen reader gets: the text without the decorations. */
  const spoken = (a: Element) => {
    const copy = a.cloneNode(true) as Element;
    for (const e of copy.querySelectorAll("[aria-hidden=true]")) e.remove();
    return copy.textContent!.replace(/\s+/g, " ").trim();
  };
  const past = show({ kind: "done" });
  expect(past.querySelector(".postmark")!.textContent).toContain("REYKJAVÍK");
  expect(past.querySelector(".postmark")!.textContent).toContain("03·01·27");
  // Over 7 characters the place is squeezed, or it would run over the ring.
  expect(past.querySelector(".postmark text")!.getAttribute("textLength")).toBe("32");
  expect(past.querySelector(".stamp.empty")).toBeNull();
  expect(spoken(past)).toBe("Viaggio passato 1 – 3 gen 2027 Islanda Reykjavík");
  unmount(card);
  const idea = show({ kind: "idea" });
  expect(idea.querySelector(".postmark")).toBeNull();
  expect(idea.querySelector(".stamp.empty")).toBeTruthy();
  expect(spoken(idea)).toBe("Date da decidere Islanda Reykjavík");
});
