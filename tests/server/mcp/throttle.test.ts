import { afterEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../../../src/server/db/index.js";
import { createWebApp } from "../../../src/server/http/app.js";
import { BadRequestError } from "../../../src/server/errors.js";
import { registerAllTools } from "../../../src/server/mcp/server.js";
import { WriteThrottle, revisionBudget } from "../../../src/server/mcp/throttle.js";
import { changePlan, listRevisions } from "../../../src/server/trips/revisions.js";
import { upsertUser } from "../../../src/server/users.js";
import { call, ok, revisionCount, setup, type Ctx } from "./helpers.js";

const T = "dublino-2026";
const BUDGET_MSG = "Questo viaggio ha troppe revisioni: chiedi ad Antonio di fare pulizia";

/** Adds `n` plain revision rows to a trip (one transaction). */
function seedRevisions(db: Db, tripId: string, n: number, snapshot = "{}"): void {
  const ins = db.$client.prepare(
    "INSERT INTO revisions (trip_id, created_at, actor, summary, snapshot_json) VALUES (?, ?, 'antonio', 'seed', ?)",
  );
  db.$client.transaction(() => {
    for (let i = 0; i < n; i++) ins.run(tripId, "2026-01-01T00:00:00.000Z", snapshot);
  })();
}

describe("WriteThrottle", () => {
  it("allows 20 writes a minute, refuses the 21st with a retry time, and frees up after the minute", () => {
    let t = 0;
    const th = new WriteThrottle({ now: () => t });
    for (let i = 0; i < 20; i++) expect(th.take("g1")).toEqual({ ok: true });
    const r = th.take("g1");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.retryAfterS).toBeGreaterThan(0);
    expect(th.take("g2")).toEqual({ ok: true });
    t += 61_000;
    expect(th.take("g1")).toEqual({ ok: true });
  });

  it("allows 200 writes an hour", () => {
    let t = 0;
    const th = new WriteThrottle({ now: () => t });
    for (let i = 0; i < 200; i++) {
      if (i > 0 && i % 20 === 0) t += 61_000;
      expect(th.take("g"), `write ${i + 1}`).toEqual({ ok: true });
    }
    t += 61_000;
    const r = th.take("g");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.retryAfterS).toBeGreaterThan(60);
  });

  it("a write refused by the minute limit does not count towards the hour", () => {
    let t = 0;
    const th = new WriteThrottle({ now: () => t, perMinute: 2, perHour: 3 });
    expect(th.take("g").ok).toBe(true);
    expect(th.take("g").ok).toBe(true);
    for (let i = 0; i < 5; i++) expect(th.take("g").ok).toBe(false);
    t += 61_000;
    expect(th.take("g").ok).toBe(true);
  });
});

describe("revision budget", () => {
  let ctx: Ctx;
  afterEach(async () => {
    vi.restoreAllMocks();
    await ctx.close();
  });

  it("counts revisions and snapshot bytes of one trip", async () => {
    ctx = await setup();
    const before = revisionBudget(ctx.db, T);
    seedRevisions(ctx.db, T, 3, "x".repeat(1000));
    const after = revisionBudget(ctx.db, T);
    expect(after.count).toBe(before.count + 3);
    expect(after.bytes).toBe(before.bytes! + 3000);
    expect(after.ok).toBe(true);
    expect(revisionBudget(ctx.db, T, { maxRevisions: 10_000, maxBytes: after.bytes! }).ok).toBe(false);
    expect(revisionBudget(ctx.db, "nope")).toEqual({ count: 0, bytes: 0, ok: true });
  });

  it("measures bytes (octet_length, SQLite >= 3.43), not characters", async () => {
    ctx = await setup();
    const v = (ctx.db.$client.prepare("SELECT sqlite_version() AS v").get() as { v: string }).v.split(".").map(Number);
    expect(v[0]! > 3 || (v[0] === 3 && v[1]! >= 43)).toBe(true);
    const before = revisionBudget(ctx.db, T).bytes!;
    seedRevisions(ctx.db, T, 1, "è".repeat(1000));
    expect(revisionBudget(ctx.db, T).bytes).toBe(before + 2000);
  });

  it("over the revision count the size is not measured", async () => {
    ctx = await setup();
    seedRevisions(ctx.db, T, 2000);
    expect(revisionBudget(ctx.db, T)).toMatchObject({ ok: false, bytes: null });
  });

  it("a budget refusal uses no throttle slot", async () => {
    ctx = await setup("antonio", { throttle: new WriteThrottle({ now: () => 0, perMinute: 1 }), throttleKey: "g" });
    seedRevisions(ctx.db, T, 2000);
    for (let i = 0; i < 3; i++)
      expect((await call(ctx.client, "update_trip", { tripId: T, summary: "x", intro: "y" })).text).toBe(BUDGET_MSG);
    expect((await call(ctx.client, "add_note", { tripId: T, body: "ok" })).isError).toBe(false);
  });

  it("an MCP write on a trip with 2000 revisions is refused, add_note and reads still work", async () => {
    ctx = await setup();
    seedRevisions(ctx.db, T, 2000 - revisionBudget(ctx.db, T).count);
    expect(revisionBudget(ctx.db, T)).toMatchObject({ count: 2000, ok: false });
    const n = revisionCount(ctx.db);
    const r = await call(ctx.client, "update_trip", { tripId: T, summary: "Titolo", title: "Dublino!" });
    expect(r).toMatchObject({ isError: true, text: BUDGET_MSG });
    expect(revisionCount(ctx.db)).toBe(n);
    expect((await call(ctx.client, "add_note", { tripId: T, body: "ciao" })).isError).toBe(false);
    expect((await call(ctx.client, "list_trips")).isError).toBe(false);
  });

  it("revert on a budget-limited trip is refused via MCP but allowed via the web API", async () => {
    ctx = await setup();
    changePlan(ctx.db, T, "antonio", "Cambio titolo", (p) => ({ ...p, title: "Prima" }));
    const target = listRevisions(ctx.db, T)[0]!.id;
    seedRevisions(ctx.db, T, 2000);
    const r = await call(ctx.client, "revert_to_revision", { tripId: T, revisionId: target });
    expect(r).toMatchObject({ isError: true, text: BUDGET_MSG });

    upsertUser(ctx.db, { id: "antonio", name: "Antonio", tailscaleLogin: "antonio@example.com" });
    const web = createWebApp(ctx.db, { env: {} });
    const res = await web.request(`/api/trips/${T}/revisions/${target}/restore`, {
      method: "POST",
      headers: { "Tailscale-User-Login": "antonio@example.com", "Content-Type": "application/json" },
    });
    expect(res.status).toBe(200);
  });
});

describe("write guard coverage", () => {
  it("every tool that is not read-only calls guardWrite first; read tools never do", () => {
    const tools: Array<{ name: string; readOnly: boolean; cb: (args: unknown) => Promise<{ isError?: boolean; content: Array<{ text: string }> }> }> = [];
    const server = {
      registerTool: (name: string, cfg: { annotations: { readOnlyHint?: boolean } }, cb: never) =>
        tools.push({ name, readOnly: cfg.annotations.readOnlyHint === true, cb }),
    };
    const calls: Array<[string, string | undefined]> = [];
    let current = "";
    const ctx = {
      db: {} as never,
      actor: { userId: "antonio" },
      server: server as never,
      guardWrite: (tripId?: string) => {
        calls.push([current, tripId]);
        throw new BadRequestError("bloccato");
      },
    };
    registerAllTools(ctx);
    expect(tools.length).toBe(21);
    vi.spyOn(console, "error").mockImplementation(() => {});
    return (async () => {
      for (const t of tools) {
        current = t.name;
        const before = calls.length;
        const r = await t.cb({ tripId: "trip-x" });
        if (t.readOnly) {
          expect(calls.length, t.name).toBe(before);
        } else {
          expect(calls.slice(before), t.name).toEqual([[t.name, t.name === "add_note" ? undefined : "trip-x"]]);
          expect(r.content[0]!.text, t.name).toBe("bloccato");
        }
      }
      expect(tools.filter((t) => !t.readOnly)).toHaveLength(14);
    })();
  });
});

describe("write throttling through MCP", () => {
  let ctx: Ctx;
  afterEach(async () => {
    vi.restoreAllMocks();
    await ctx.close();
  });

  it("the 21st write in a minute is refused in Italian and writes no revision; reads still work", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const t = 0;
    ctx = await setup("antonio", { throttle: new WriteThrottle({ now: () => t }), throttleKey: "grant-1" });
    for (let i = 0; i < 20; i++) await ok(ctx.client, "update_trip", { tripId: T, summary: `Modifica ${i}`, intro: `v${i}` });
    const n = revisionCount(ctx.db);
    const r = await call(ctx.client, "update_trip", { tripId: T, summary: "Troppe", intro: "x" });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^Troppe modifiche in poco tempo: riprova tra \d+ secondi\.$/);
    expect(revisionCount(ctx.db)).toBe(n);
    // Notes are throttled too (writes), reads are not.
    expect((await call(ctx.client, "add_note", { tripId: T, body: "ciao" })).isError).toBe(true);
    expect((await call(ctx.client, "list_trips")).isError).toBe(false);
    // One security line on the transition, not one per refused write.
    const lines = warn.mock.calls.map((c) => JSON.parse(c[0] as string));
    expect(lines).toEqual([{ event: "rate_limited", userId: "antonio", reason: "mcp_writes" }]);
  });

  it("create_trip is throttled too", async () => {
    ctx = await setup("antonio", { throttle: new WriteThrottle({ now: () => 0, perMinute: 1 }), throttleKey: "g" });
    await ok(ctx.client, "add_note", { tripId: T, body: "uno" });
    const r = await call(ctx.client, "create_trip", {
      summary: "Nuovo", title: "X", destination: "X", startDate: "2027-01-01", endDate: "2027-01-02",
      timezone: "Europe/Rome", theme: { primary: "#000000", accent: "#ffffff", eyebrow: "X" }, days: [],
    });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("Troppe modifiche");
  });
});
