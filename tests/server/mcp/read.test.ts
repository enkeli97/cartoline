import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { call, ok, setup, type Ctx } from "./helpers.js";

let ctx: Ctx;
beforeEach(async () => {
  ctx = await setup();
});
afterEach(async () => {
  await ctx.close();
});

const READ_TOOLS = ["list_trips", "get_trip_overview", "get_day", "get_stop", "get_guide"];

describe("read tools", () => {
  it("every read tool has readOnlyHint", async () => {
    const { tools } = await ctx.client.listTools();
    for (const name of READ_TOOLS) {
      const t = tools.find((x) => x.name === name);
      expect(t, name).toBeDefined();
      expect(t!.annotations?.readOnlyHint, name).toBe(true);
    }
  });

  it("server has Italian instructions within budget", () => {
    const instr = ctx.client.getInstructions() ?? "";
    expect(instr.length).toBeGreaterThan(200);
    expect(instr.length).toBeLessThanOrEqual(1500);
    expect(instr).toContain("summary");
    expect(instr).toContain("get_trip_overview");
  });

  it("list_trips is compact", async () => {
    const trips = await ok(ctx.client, "list_trips");
    expect(trips).toEqual([
      expect.objectContaining({ id: "dublino-2026", title: expect.any(String), startDate: expect.any(String) }),
    ]);
    expect(trips[0].slug).toBeUndefined();
  });

  it("overview stays under budget", async () => {
    const r = await call(ctx.client, "get_trip_overview", { tripId: "dublino-2026" });
    expect(r.isError).toBe(false);
    expect(Buffer.byteLength(r.text, "utf8")).toBeLessThanOrEqual(4096);
    expect(r.text).not.toContain("null");
    const o = r.json;
    expect(o.id).toBe("dublino-2026");
    expect(o.days).toHaveLength(3);
    expect(o.days[0].stops[0]).toEqual(
      expect.objectContaining({ id: expect.any(String), title: expect.any(String), badgeType: expect.any(String) }),
    );
    expect(o.days[0].stops[0].summary).toBeUndefined();
    expect(o.guideCounts).toEqual(
      expect.objectContaining({ food: expect.any(Number), art: expect.any(Number), tip: expect.any(Number) }),
    );
    expect(o.bookings.length).toBeGreaterThan(0);
    expect(o.theme.primary).toMatch(/^#/);
  });

  it("overview formats stop times as ranges", async () => {
    const o = await ok(ctx.client, "get_trip_overview", { tripId: "dublino-2026" });
    const times: string[] = o.days.flatMap((d: any) => d.stops.map((s: any) => s.time)).filter(Boolean);
    expect(times.some((t) => /^\d\d:\d\d–\d\d:\d\d$/.test(t))).toBe(true);
  });

  it("get_day returns 7 stops for day1 with places", async () => {
    const r = await call(ctx.client, "get_day", { tripId: "dublino-2026", dayId: "day1" });
    expect(r.isError).toBe(false);
    expect(r.json.id).toBe("day1");
    expect(r.json.stops).toHaveLength(7);
    expect(r.json.stops.some((s: any) => Array.isArray(s.places) && s.places.length > 0)).toBe(true);
  });

  it("get_stop returns one stop with its day", async () => {
    const s = await ok(ctx.client, "get_stop", { tripId: "dublino-2026", stopId: "d1-1" });
    expect(s.id).toBe("d1-1");
    expect(s.dayId).toBe("day1");
    expect(typeof s.title).toBe("string");
  });

  it("get_guide returns entries of one kind", async () => {
    const entries = await ok(ctx.client, "get_guide", { tripId: "dublino-2026", kind: "food" });
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) expect(e.kind ?? "food").toBe("food");
  });

  it("unknown trip gives an Italian error", async () => {
    for (const [name, args] of [
      ["get_trip_overview", { tripId: "nope" }],
      ["get_day", { tripId: "nope", dayId: "day1" }],
      ["get_stop", { tripId: "nope", stopId: "d1-1" }],
      ["get_guide", { tripId: "nope", kind: "food" }],
    ] as const) {
      const r = await call(ctx.client, name, args);
      expect(r.isError, name).toBe(true);
      expect(r.text, name).toBe("Viaggio non trovato");
    }
  });

  it("unknown day and stop give Italian errors", async () => {
    expect((await call(ctx.client, "get_day", { tripId: "dublino-2026", dayId: "x" })).text).toBe("Giorno non trovato");
    expect((await call(ctx.client, "get_stop", { tripId: "dublino-2026", stopId: "x" })).text).toBe("Tappa non trovata");
  });
});
