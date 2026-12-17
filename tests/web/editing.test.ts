import { describe, expect, it } from "vitest";
import {
  checkStopTimes,
  withStopOrder,
  actorLabel,
  deleteMessage,
  editDirty,
  emptyDraft,
  draftFrom,
  needsLeaveConfirm,
  leaveDecision,
  diaryDays,
  formatWhen,
  isRestorable,
  moveToDayIds,
  restoreMessage,
  heroHeading,
  sameOrder,
  stopNotes,
} from "../../src/web/lib/editing.js";
import type { TripDoc } from "../../src/shared/trip.js";

const users = [
  { id: "antonio", name: "Antonio" },
  { id: "francesca", name: "Francesca" },
];

describe("actorLabel", () => {
  it("names users and LLM writes", () => {
    expect(actorLabel("antonio", users)).toBe("Antonio");
    expect(actorLabel("llm:antonio", users)).toBe("Claude per Antonio");
  });
  it("falls back to the raw id", () => {
    expect(actorLabel("ghost", users)).toBe("ghost");
    expect(actorLabel("llm:ghost", users)).toBe("Claude per ghost");
    expect(actorLabel("import", [])).toBe("import");
  });
});

describe("formatWhen", () => {
  it("formats Italian date and time in the given zone", () => {
    expect(formatWhen("2026-12-16T13:30:00.000Z", "Europe/Rome")).toBe("16 dic 2026, 14:30");
  });
  it("returns the input for garbage", () => {
    expect(formatWhen("boh")).toBe("boh");
  });
});

describe("isRestorable", () => {
  const revs = [{ id: 9 }, { id: 5 }, { id: 2 }];
  it("excludes the oldest (creation) revision", () => {
    expect(revs.map((r) => isRestorable(revs, r))).toEqual([true, true, false]);
  });
});

describe("messages", () => {
  it("match the spec wording", () => {
    expect(deleteMessage("Guinness")).toBe("Eliminare «Guinness»? Potrai ripristinarla da Modifiche.");
    expect(restoreMessage("Eliminata tappa «X»")).toBe("Annullare la modifica «Eliminata tappa «X»»? Il piano tornerà com'era prima.");
  });
});

describe("reorder helpers", () => {
  it("sameOrder", () => {
    expect(sameOrder(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameOrder(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameOrder(["a"], ["a", "b"])).toBe(false);
  });
  it("moveToDayIds appends the stop to the target day's list", () => {
    const days = [
      { id: "d2", stops: [{ id: "a" }, { id: "b" }] },
      { id: "d3", stops: [{ id: "c" }] },
    ];
    expect(moveToDayIds(days, "d3", "a")).toEqual(["c", "a"]);
    expect(moveToDayIds(days, "d3", "c")).toEqual(["c"]);
  });
});

describe("diary", () => {
  const stop = (id: string) => ({ id, title: id });
  const trip = {
    days: [
      { id: "d1", date: "2026-05-01", title: "Uno", stops: [stop("a"), stop("b")] },
      { id: "d2", date: "2026-05-02", title: "Due", stops: [stop("c")] },
    ],
    checks: [{ stopId: "a", doneAt: "x", doneBy: "antonio" }],
    notes: [
      { id: "n1", stopId: "a", author: "antonio", body: "ok", createdAt: "1" },
      { id: "n2", stopId: "b", author: "francesca", body: "nota su non spuntata", createdAt: "2" },
      { id: "n3", stopId: null, author: "antonio", body: "viaggio", createdAt: "3" },
    ],
  } as unknown as TripDoc;
  it("lists checked or annotated stops per day, skipping empty days", () => {
    const d = diaryDays(trip);
    expect(d.map((x) => x.day.id)).toEqual(["d1"]);
    expect(d[0]!.entries.map((e) => [e.stop.id, e.done, e.notes.length])).toEqual([
      ["a", true, 1],
      ["b", false, 1],
    ]);
  });
  it("stopNotes filters by stop, oldest first", () => {
    expect(stopNotes(trip.notes, "a").map((n) => n.id)).toEqual(["n1"]);
    expect(stopNotes(trip.notes, null).map((n) => n.id)).toEqual(["n3"]);
  });
});

describe("heroHeading", () => {
  it("keeps the trip title and adds the diary line only on the diary of a done trip", () => {
    expect(heroHeading({ title: "Dublino", status: "done" }, "diary")).toEqual({ title: "Dublino", eyebrowOverride: "Diario di viaggio" });
    expect(heroHeading({ title: "Dublino", status: "done" }, "food")).toEqual({ title: "Dublino", eyebrowOverride: null });
    expect(heroHeading({ title: "Dublino", status: "planned" }, "diary")).toEqual({ title: "Dublino", eyebrowOverride: null });
  });
});

describe("checkStopTimes", () => {
  it("rejects an end time before the start, in Italian", () => {
    expect(checkStopTimes("11:00", "10:30")).toBe("L'orario di fine è prima dell'inizio");
  });
  it("accepts equal, ordered or partial times", () => {
    expect(checkStopTimes("10:00", "10:00")).toBeNull();
    expect(checkStopTimes("09:30", "10:00")).toBeNull();
    expect(checkStopTimes("", "08:00")).toBeNull();
    expect(checkStopTimes("08:00", "")).toBeNull();
    expect(checkStopTimes("", "")).toBeNull();
  });
});

describe("withStopOrder", () => {
  const day = { stops: [{ id: "a" }, { id: "b" }, { id: "c" }] };
  it("follows the given order", () => {
    expect(withStopOrder(day, ["c", "a", "b"]).map((s) => s.id)).toEqual(["c", "a", "b"]);
  });
  it("skips unknown and repeated ids and keeps missing stops at the end", () => {
    expect(withStopOrder(day, ["b", "x", "b"]).map((s) => s.id)).toEqual(["b", "a", "c"]);
  });
});

describe("editDirty", () => {
  const stop = { title: "Title", startTime: null, endTime: "18:00", timeLabel: null };
  const form = { title: "  Title ", start: "", end: "18:00", label: " ", day: "d1" };
  it("is false for an untouched form", () => {
    expect(editDirty(stop, "d1", form)).toBe(false);
  });
  it("is true for a changed field or day", () => {
    expect(editDirty(stop, "d1", { ...form, start: "09:00" })).toBe(true);
    expect(editDirty(stop, "d1", { ...form, title: "Other" })).toBe(true);
    expect(editDirty(stop, "d1", { ...form, label: "sera" })).toBe(true);
    expect(editDirty(stop, "d1", { ...form, day: "d2" })).toBe(true);
  });
  it("is true when a time is cleared", () => {
    expect(editDirty(stop, "d1", { ...form, end: "" })).toBe(true);
  });
});

describe("stop detail draft", () => {
  const stop = { title: "Trinity", startTime: "10:00", endTime: null, timeLabel: "Mattina" };
  it("fills the form from the stop and keeps the note", () => {
    expect(draftFrom(stop, "d1", "appunto")).toEqual({
      editing: true,
      title: "Trinity",
      start: "10:00",
      end: "",
      label: "Mattina",
      day: "d1",
      note: "appunto",
      editError: "",
      deleteError: "",
      noteError: "",
    });
    expect(emptyDraft().editing).toBe(false);
  });
  it("asks before leaving only with an open, changed form", () => {
    const d = draftFrom(stop, "d1");
    expect(needsLeaveConfirm(stop, "d1", d)).toBe(false);
    expect(needsLeaveConfirm(stop, "d1", { ...d, title: "Trinity College" })).toBe(true);
    expect(needsLeaveConfirm(stop, "d1", { ...d, day: "d2" })).toBe(true);
    // Not editing: closing is immediate whatever the fields hold.
    expect(needsLeaveConfirm(stop, "d1", { ...d, editing: false, title: "X" })).toBe(false);
    // The stop is gone (deleted elsewhere): nothing to protect.
    expect(needsLeaveConfirm(undefined, "d1", { ...d, title: "X" })).toBe(false);
  });
});

describe("leaveDecision", () => {
  it("waits while a write is in flight, even with unsaved edits", () => {
    expect(leaveDecision(true, false)).toBe("wait");
    expect(leaveDecision(true, true)).toBe("wait");
  });
  it("asks with unsaved edits and goes at once otherwise", () => {
    expect(leaveDecision(false, true)).toBe("confirm");
    expect(leaveDecision(false, false)).toBe("go");
  });
});
