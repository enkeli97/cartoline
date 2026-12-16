import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { listRevisions } from "../../../src/server/trips/revisions.js";
import { loadPlan } from "../../../src/server/trips/plan-store.js";
import { LISBON, LISBON_THEME, call, ok, revisionCount, setup, type Ctx } from "./helpers.js";

let ctx: Ctx;
beforeEach(async () => {
  ctx = await setup();
});
afterEach(async () => {
  await ctx.close();
});


describe("trip tools", () => {
  it("create_trip builds a skeleton readable via get_trip_overview", async () => {
    const created = await ok(ctx.client, "create_trip", LISBON);
    expect(created.tripId).toBe("lisbona-2027");
    expect(created.days).toHaveLength(2);
    expect(created.days[0].stopIds).toHaveLength(2);
    for (const d of created.days) {
      expect(d.dayId).toMatch(/^lisbona-2027-[a-z0-9]{8}$/);
      for (const s of d.stopIds ?? []) expect(s).toMatch(/^lisbona-2027-[a-z0-9]{8}$/);
    }
    const o = await ok(ctx.client, "get_trip_overview", { tripId: "lisbona-2027" });
    expect(o.title).toBe("Lisbona 2027");
    expect(o.status).toBe("planned");
    expect((await ok(ctx.client, "get_trip_settings", { tripId: "lisbona-2027" })).theme).toEqual(LISBON_THEME);
    expect(o.days.map((d: any) => d.stops.length)).toEqual([2, 1]);
    expect(o.days[0].stops[0].time).toBe("10:00–11:30");
    expect(o.days[1].stops[0].time).toBe("mattina");

    const revs = listRevisions(ctx.db, "lisbona-2027");
    expect(revs).toHaveLength(1);
    expect(revs[0]).toMatchObject({ actor: "llm:antonio", summary: "Creato lo scheletro di Lisbona" });
  });

  it("slug clash gets a suffix", async () => {
    await ok(ctx.client, "create_trip", LISBON);
    const before = JSON.stringify(loadPlan(ctx.db, "lisbona-2027"));
    const second = await ok(ctx.client, "create_trip", { ...LISBON, title: "Lisbona bis" });
    expect(second.tripId).toBe("lisbona-2027-2");
    expect(JSON.stringify(loadPlan(ctx.db, "lisbona-2027"))).toBe(before);
    expect(loadPlan(ctx.db, "lisbona-2027-2")!.title).toBe("Lisbona bis");
    expect(loadPlan(ctx.db, "lisbona-2027-2")!.slug).toBe("lisbona-2027-2");
  });

  it("invalid timezone is rejected and nothing is created", async () => {
    const n = revisionCount(ctx.db);
    const r = await call(ctx.client, "create_trip", { ...LISBON, timezone: "Europe/Atlantide" });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Fuso orario");
    expect(loadPlan(ctx.db, "lisbona-2027")).toBeNull();
    expect(revisionCount(ctx.db)).toBe(n);
  });

  it("non-calendar dates are rejected", async () => {
    const r1 = await call(ctx.client, "create_trip", { ...LISBON, endDate: "2027-02-30" });
    expect(r1.isError).toBe(true);
    expect(r1.text).toContain("Data inesistente");
    const days = [{ ...LISBON.days[0], date: "2027-02-30" }];
    expect((await call(ctx.client, "create_trip", { ...LISBON, days })).isError).toBe(true);
    expect(loadPlan(ctx.db, "lisbona-2027")).toBeNull();
  });

  it("endDate before startDate is rejected in Italian", async () => {
    const r = await call(ctx.client, "create_trip", { ...LISBON, endDate: "2027-04-09" });
    expect(r.isError).toBe(true);
    expect(r.text).toBe("La data di fine non può precedere quella di inizio");
    const { tripId } = await ok(ctx.client, "create_trip", LISBON);
    const n = revisionCount(ctx.db);
    const u = await call(ctx.client, "update_trip", { summary: "Date", tripId, endDate: "2027-04-01" });
    expect(u.text).toBe("La data di fine non può precedere quella di inizio");
    expect(revisionCount(ctx.db)).toBe(n);
  });

  it("validation messages are Italian", async () => {
    const r = await call(ctx.client, "create_trip", { ...LISBON, title: "" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/Troppo piccolo|caratteri/);
  });

  it("over-long ids and titles are rejected", async () => {
    const { tripId } = await ok(ctx.client, "create_trip", LISBON);
    const long = await call(ctx.client, "get_day", { tripId, dayId: "x".repeat(101) });
    expect(long.isError).toBe(true);
    expect(long.text).not.toBe("Giorno non trovato");
    expect((await call(ctx.client, "upsert_day", { summary: "x", tripId, date: "2027-04-12", title: "t".repeat(201) })).isError).toBe(true);
    expect((await call(ctx.client, "update_trip", { summary: "x", tripId, intro: "i".repeat(10001) })).isError).toBe(true);
  });

  it("an incomplete theme is rejected", async () => {
    const r = await call(ctx.client, "create_trip", { ...LISBON, theme: { primary: "#112233" } });
    expect(r.isError).toBe(true);
  });

  it("each write produces exactly one revision with summary and llm actor", async () => {
    const { tripId, days } = await ok(ctx.client, "create_trip", LISBON);
    const steps: Array<[string, Record<string, unknown>]> = [
      ["update_trip", { summary: "Titolo aggiornato", tripId, title: "Lisbona e Sintra", status: "ongoing" }],
      ["upsert_day", { summary: "Aggiunto giorno Sintra", tripId, date: "2027-04-12", title: "Sintra" }],
      ["upsert_day", { summary: "Rinominato giorno 1", tripId, dayId: days[0].dayId, date: "2027-04-10", title: "Alfama" }],
    ];
    for (const [name, args] of steps) {
      const before = listRevisions(ctx.db, tripId).length;
      await ok(ctx.client, name, args);
      const revs = listRevisions(ctx.db, tripId);
      expect(revs.length, name).toBe(before + 1);
      expect(revs[0]).toMatchObject({ actor: "llm:antonio", summary: args.summary });
    }
    const p = loadPlan(ctx.db, tripId)!;
    expect(p.title).toBe("Lisbona e Sintra");
    expect(p.status).toBe("ongoing");
    expect(p.days.map((d) => d.title)).toEqual(["Alfama", "Belém", "Sintra"]);
    expect(p.days[0]!.stops).toHaveLength(2);
  });

  it("update_trip returns a short ack and validates the timezone", async () => {
    const { tripId } = await ok(ctx.client, "create_trip", LISBON);
    const ack = await ok(ctx.client, "update_trip", { summary: "Nuovo tema", tripId, theme: { ...LISBON_THEME, eyebrow: "Lisboa" } });
    expect(ack).toEqual({ ok: true, revisionSummary: "Nuovo tema" });
    const r = await call(ctx.client, "update_trip", { summary: "Fuso", tripId, timezone: "Mars/Olympus" });
    expect(r.isError).toBe(true);
  });

  it("upsert_day inserts at a position and rejects unknown days", async () => {
    const { tripId } = await ok(ctx.client, "create_trip", LISBON);
    const { dayId } = await ok(ctx.client, "upsert_day", {
      summary: "Giorno di arrivo", tripId, date: "2027-04-09", title: "Arrivo", position: 0,
    });
    expect(loadPlan(ctx.db, tripId)!.days[0]!.id).toBe(dayId);
    const n = revisionCount(ctx.db);
    const r = await call(ctx.client, "upsert_day", { summary: "x", tripId, dayId: "day1", date: "2027-04-09", title: "X" });
    expect(r.isError).toBe(true);
    expect(r.text).toBe("Giorno non trovato");
    expect(revisionCount(ctx.db)).toBe(n);
  });

  it("upsert_day accepts only http(s) gmapsUrl", async () => {
    const { tripId } = await ok(ctx.client, "create_trip", LISBON);
    const bad = await call(ctx.client, "upsert_day", {
      summary: "x", tripId, date: "2027-04-12", title: "X", gmapsUrl: "javascript:alert(1)",
    });
    expect(bad.isError).toBe(true);
    await ok(ctx.client, "upsert_day", {
      summary: "Con mappa", tripId, date: "2027-04-12", title: "X", gmapsUrl: "https://maps.app.goo.gl/abc",
    });
  });

  it("delete_day refuses a day with stops unless forced", async () => {
    const { tripId, days } = await ok(ctx.client, "create_trip", LISBON);
    const n = revisionCount(ctx.db);
    const r = await call(ctx.client, "delete_day", { summary: "Via il giorno 1", tripId, dayId: days[0].dayId });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("tappe");
    expect(revisionCount(ctx.db)).toBe(n);
    await ok(ctx.client, "delete_day", { summary: "Via il giorno 1", tripId, dayId: days[0].dayId, force: true });
    expect(loadPlan(ctx.db, tripId)!.days.map((d) => d.id)).toEqual([days[1].dayId]);
  });

  it("write tools are annotated; delete_day is destructive", async () => {
    const { tools } = await ctx.client.listTools();
    const by = (n: string) => tools.find((t) => t.name === n)!;
    expect(by("delete_day").annotations?.destructiveHint).toBe(true);
    for (const n of ["create_trip", "update_trip", "upsert_day"]) {
      expect(by(n).annotations?.readOnlyHint, n).toBe(false);
      expect(by(n).annotations?.destructiveHint, n).toBe(false);
      expect((by(n).inputSchema.required ?? []) as string[], n).toContain("summary");
    }
  });
});
