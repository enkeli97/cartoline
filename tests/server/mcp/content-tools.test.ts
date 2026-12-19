import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listNotes } from "../../../src/server/trips/diary.js";
import { loadPlan } from "../../../src/server/trips/plan-store.js";
import { listRevisions, revertToRevision } from "../../../src/server/trips/revisions.js";
import { LISBON, call, ok, revisionCount, setup, type Ctx } from "./helpers.js";

let ctx: Ctx;
let tripId: string;
let day1: string;
let day2: string;
let castle: string;

beforeEach(async () => {
  ctx = await setup();
  const created = await ok(ctx.client, "create_trip", LISBON);
  tripId = created.tripId;
  day1 = created.days[0].dayId;
  day2 = created.days[1].dayId;
  castle = created.days[0].stopIds[0];
});
afterEach(async () => {
  await ctx.close();
});

const ID = /^lisbona-2027-[a-z0-9]{8}$/;
const plan = () => loadPlan(ctx.db, tripId)!;
const stopsOf = (dayId: string) => plan().days.find((d) => d.id === dayId)!.stops;

describe("content tools", () => {
  it("fills the Lisbon skeleton end to end", async () => {
    // new stop at position 1 of day 1
    const { stopId } = await ok(ctx.client, "upsert_stop", {
      summary: "Aggiunto Miradouro", tripId, dayId: day1, position: 1, title: "Miradouro de Santa Luzia",
      startTime: "11:30", endTime: "12:00", lat: 38.7118, lng: -9.1302, summary_text: "Vista sull'Alfama",
      wiki: "Miradouro de Santa Luzia", badgeType: "walkin",
    });
    expect(stopId).toMatch(ID);
    expect(stopsOf(day1).map((s) => s.id)[1]).toBe(stopId);
    expect(stopsOf(day1)[1]!.summary).toBe("Vista sull'Alfama");

    // update keeps unspecified fields
    await ok(ctx.client, "upsert_stop", {
      summary: "Orario Miradouro", tripId, dayId: day1, stopId, title: "Miradouro de Santa Luzia",
      startTime: "11:45", lat: 38.7118, lng: -9.1302,
    });
    const updated = stopsOf(day1)[1]!;
    expect(updated).toMatchObject({ startTime: "11:45", endTime: "12:00", wiki: "Miradouro de Santa Luzia", summary: "Vista sull'Alfama" });

    // places
    const { placeIds } = await ok(ctx.client, "set_places", {
      summary: "Luoghi del castello", tripId, stopId: castle,
      places: [
        { name: "Mura", history: "Storia", observe: "Torri", curiosity: "Pavoni", tips: "Presto" },
        { name: "Camera oscura", wiki: "Castelo de São Jorge", history: "h", observe: "o", curiosity: "c", tips: "t" },
      ],
    });
    expect(placeIds).toHaveLength(2);
    for (const id of placeIds) expect(id).toMatch(ID);
    const replaced = await ok(ctx.client, "set_places", {
      summary: "Luoghi rifatti", tripId, stopId: castle,
      places: [{ name: "Mura", history: "Storia", observe: "Torri", curiosity: "Pavoni", tips: "Presto" }],
    });
    expect(replaced.placeIds[0]).not.toBe(placeIds[0]);
    expect(stopsOf(day1)[0]!.places.map((p) => p.id)).toEqual(replaced.placeIds);

    // guide entry
    const { entryId } = await ok(ctx.client, "upsert_guide_entry", {
      summary: "Pastel de nata", tripId, kind: "food", title: "Pastel de nata", body: "Il dolce simbolo",
      extra: { where: "Belém" },
    });
    expect(entryId).toMatch(ID);
    await ok(ctx.client, "upsert_guide_entry", {
      summary: "Testo nata", tripId, entryId, kind: "food", title: "Pastel de nata", body: "Il dolce simbolo di Lisbona",
    });
    expect(plan().guide).toEqual([
      expect.objectContaining({ id: entryId, body: "Il dolce simbolo di Lisbona", extra: { where: "Belém" } }),
    ]);

    // booking linked to the castle stop
    const { bookingId } = await ok(ctx.client, "upsert_booking", {
      summary: "Biglietti castello", tripId, kind: "ticket", title: "Castelo de São Jorge",
      startsAt: "2027-04-10T10:00", status: "booked", details: "2 adulti",
    });
    expect(bookingId).toMatch(ID);
    await ok(ctx.client, "upsert_stop", {
      summary: "Collegata prenotazione", tripId, dayId: day1, stopId: castle, title: "Castelo de São Jorge",
      lat: 38.7139, lng: -9.1335, bookingId, badgeType: "booked",
    });
    expect(stopsOf(day1)[0]!.bookingId).toBe(bookingId);

    // move the miradouro to day 2, first position, new times
    const moved = await ok(ctx.client, "move_stop", {
      summary: "Miradouro al giorno 2", tripId, stopId, toDayId: day2, position: 0, startTime: "09:00", endTime: "09:30",
    });
    expect(moved).toEqual({ dayId: day2, position: 0 });
    expect(stopsOf(day2).map((s) => s.id)[0]).toBe(stopId);
    expect(stopsOf(day2)[0]).toMatchObject({ startTime: "09:00", endTime: "09:30" });
    expect(stopsOf(day1).some((s) => s.id === stopId)).toBe(false);

    // delete it
    await ok(ctx.client, "delete_stop", { summary: "Tolto Miradouro", tripId, stopId });
    expect(plan().days.flatMap((d) => d.stops).some((s) => s.id === stopId)).toBe(false);

    // note: no revision, llm author
    const before = revisionCount(ctx.db);
    const { noteId } = await ok(ctx.client, "add_note", { tripId, stopId: castle, body: "Bellissimo al tramonto" });
    expect(typeof noteId).toBe("string");
    expect(revisionCount(ctx.db)).toBe(before);
    expect(listNotes(ctx.db, tripId)).toEqual([
      expect.objectContaining({ id: noteId, stopId: castle, author: "llm:antonio", body: "Bellissimo al tramonto" }),
    ]);

    for (const r of listRevisions(ctx.db, tripId)) expect(r.actor).toBe("llm:antonio");
  });

  it("foreign ids are rejected without side effects", async () => {
    const n = revisionCount(ctx.db);
    const before = JSON.stringify(plan());
    const dublin = JSON.stringify(loadPlan(ctx.db, "dublino-2026"));
    const attempts: Array<[string, Record<string, unknown>, string]> = [
      ["upsert_stop", { summary: "x", tripId, dayId: day1, stopId: "d1-1", title: "X", lat: 1, lng: 1 }, "Tappa non trovata"],
      ["upsert_stop", { summary: "x", tripId, dayId: "day1", title: "X", lat: 1, lng: 1 }, "Giorno non trovato"],
      ["delete_stop", { summary: "x", tripId, stopId: "d1-1" }, "Tappa non trovata"],
      ["move_stop", { summary: "x", tripId, stopId: "d1-1", toDayId: day1 }, "Tappa non trovata"],
      ["move_stop", { summary: "x", tripId, stopId: castle, toDayId: "day2" }, "Giorno non trovato"],
      ["set_places", { summary: "x", tripId, stopId: "d1-1", places: [] }, "Tappa non trovata"],
      ["upsert_stop", { summary: "x", tripId: "nope", dayId: day1, title: "X", lat: 1, lng: 1 }, "Viaggio non trovato"],
      ["upsert_stop", { summary: "x", tripId, dayId: day1, title: "X", lat: 1, lng: 1, bookingId: "nope" }, "Prenotazione non trovata"],
      ["delete_guide_entry", { summary: "x", tripId, entryId: "nope" }, "Voce della guida non trovata"],
      ["delete_booking", { summary: "x", tripId, bookingId: "nope" }, "Prenotazione non trovata"],
      ["add_note", { tripId, stopId: "d1-1", body: "x" }, "Tappa non trovata"],
      ["add_note", { tripId: "nope", body: "x" }, "Viaggio non trovato"],
    ];
    for (const [name, args, message] of attempts) {
      const r = await call(ctx.client, name, args);
      expect(r.isError, name).toBe(true);
      expect(r.text, name).toBe(message);
    }
    expect(revisionCount(ctx.db)).toBe(n);
    expect(JSON.stringify(plan())).toBe(before);
    expect(JSON.stringify(loadPlan(ctx.db, "dublino-2026"))).toBe(dublin);
    expect(listNotes(ctx.db, tripId)).toHaveLength(0);
  });

  it("a booking can drop its time, and reverting brings the time back", async () => {
    const booking = { tripId, kind: "lodging", title: "Hotel", status: "booked" };
    const { bookingId } = await ok(ctx.client, "upsert_booking", {
      ...booking, summary: "Hotel", startsAt: "2027-04-10T00:00", endsAt: "2027-04-12T11:00",
    });
    await ok(ctx.client, "upsert_booking", {
      ...booking, summary: "Hotel senza orario", bookingId, startsAt: "2027-04-10", endsAt: "2027-04-12",
    });
    expect(plan().bookings[0]).toMatchObject({ startsAt: "2027-04-10", endsAt: "2027-04-12" });

    const latest = listRevisions(ctx.db, tripId).find((r) => r.summary === "Hotel senza orario")!;
    revertToRevision(ctx.db, tripId, latest.id, "antonio");
    expect(plan().bookings[0]).toMatchObject({ startsAt: "2027-04-10T00:00", endsAt: "2027-04-12T11:00" });
  });

  it("delete_booking clears links on stops", async () => {
    const { bookingId } = await ok(ctx.client, "upsert_booking", {
      summary: "Biglietti", tripId, kind: "ticket", title: "Castello", status: "booked",
    });
    await ok(ctx.client, "upsert_stop", {
      summary: "Link", tripId, dayId: day1, stopId: castle, title: "Castelo", lat: 38.7, lng: -9.1, bookingId,
    });
    await ok(ctx.client, "delete_booking", { summary: "Tolta prenotazione", tripId, bookingId });
    expect(plan().bookings).toHaveLength(0);
    expect(stopsOf(day1)[0]!.bookingId).toBeNull();
  });

  it("URL-shaped wiki/commons titles and bad datetimes are rejected", async () => {
    const n = revisionCount(ctx.db);
    const bad: Array<[string, Record<string, unknown>]> = [
      ["upsert_stop", { summary: "x", tripId, dayId: day1, title: "X", lat: 1, lng: 1, wiki: "javascript:alert(1)" }],
      ["upsert_stop", { summary: "x", tripId, dayId: day1, title: "X", lat: 1, lng: 1, commons: "https://evil.example/x.jpg" }],
      ["set_places", { summary: "x", tripId, stopId: castle, places: [{ name: "a", wiki: "http://x", history: "", observe: "", curiosity: "", tips: "" }] }],
      ["upsert_booking", { summary: "x", tripId, kind: "ticket", title: "X", status: "todo", startsAt: "2027-02-29T10:00" }],
      ["upsert_booking", { summary: "x", tripId, kind: "ticket", title: "X", status: "todo", startsAt: "2027-02-29" }],
      ["upsert_booking", { summary: "x", tripId, kind: "ticket", title: "X", status: "todo", startsAt: "2027-04-10T" }],
      ["upsert_stop", { summary: "", tripId, dayId: day1, title: "X", lat: 1, lng: 1 }],
    ];
    for (const [name, args] of bad) expect((await call(ctx.client, name, args)).isError, JSON.stringify(args)).toBe(true);
    expect(revisionCount(ctx.db)).toBe(n);
  });

  it("ids are unique and never reused across tool calls", async () => {
    const a = (await ok(ctx.client, "upsert_stop", { summary: "A", tripId, dayId: day1, title: "A", lat: 1, lng: 1 })).stopId;
    const b = (await ok(ctx.client, "upsert_stop", { summary: "B", tripId, dayId: day1, title: "B", lat: 1, lng: 1 })).stopId;
    await ok(ctx.client, "delete_stop", { summary: "Tolta A", tripId, stopId: a });
    const c = (await ok(ctx.client, "upsert_stop", { summary: "C", tripId, dayId: day1, title: "C", lat: 1, lng: 1 })).stopId;
    expect(new Set([a, b, c]).size).toBe(3);
    for (const id of [a, b, c]) expect(id).toMatch(ID);
  });

  it("move_stop reorders within the same day", async () => {
    await ok(ctx.client, "upsert_stop", { summary: "Terza", tripId, dayId: day1, title: "Terza", lat: 1, lng: 1 });
    const before = stopsOf(day1).map((s) => s.id);
    expect(before).toHaveLength(3);
    const res = await ok(ctx.client, "move_stop", { summary: "Castello in fondo", tripId, stopId: before[0], toDayId: day1, position: 2 });
    expect(res).toEqual({ dayId: day1, position: 2 });
    expect(stopsOf(day1).map((s) => s.id)).toEqual([before[1], before[2], before[0]]);
  });

  it("end time before start time is rejected in Italian", async () => {
    const n = revisionCount(ctx.db);
    const msg = "L'orario di fine non può precedere quello di inizio";
    const a = await call(ctx.client, "upsert_stop", { summary: "x", tripId, dayId: day1, stopId: castle, title: "C", lat: 1, lng: 1, endTime: "09:00" });
    expect(a.text).toBe(msg);
    const b = await call(ctx.client, "move_stop", { summary: "x", tripId, stopId: castle, toDayId: day2, startTime: "12:00", endTime: "11:00" });
    expect(b.text).toBe(msg);
    expect(revisionCount(ctx.db)).toBe(n);
  });

  it("guide extra is size- and depth-limited", async () => {
    const base = { summary: "x", tripId, kind: "food", title: "X", body: "b" };
    await ok(ctx.client, "upsert_guide_entry", { ...base, extra: { a: "s", b: [1, "x"], c: { d: { e: "ok" } } } });
    expect((await call(ctx.client, "upsert_guide_entry", { ...base, extra: { a: "s".repeat(5001) } })).isError).toBe(true);
    expect((await call(ctx.client, "upsert_guide_entry", { ...base, extra: { a: { b: { c: { d: "deep" } } } } })).isError).toBe(true);
  });

  it("descriptions explain required fields and kept notes", async () => {
    const { tools } = await ctx.client.listTools();
    const d = (n: string) => tools.find((t) => t.name === n)!.description ?? "";
    expect(d("upsert_stop")).toMatch(/title, lat and lng are required/);
    expect(d("delete_stop")).toMatch(/notes and checks/i);
    expect(d("delete_day")).toMatch(/notes and checks/i);
  });

  it("delete tools are destructive, others are not", async () => {
    const { tools } = await ctx.client.listTools();
    const by = (n: string) => tools.find((t) => t.name === n)!;
    for (const n of ["delete_stop", "delete_guide_entry", "delete_booking"]) expect(by(n).annotations?.destructiveHint, n).toBe(true);
    for (const n of ["upsert_stop", "move_stop", "set_places", "upsert_guide_entry", "upsert_booking", "add_note"])
      expect(by(n).annotations?.destructiveHint, n).toBe(false);
  });
});
