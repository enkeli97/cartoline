import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadPlan } from "../../../src/server/trips/plan-store.js";
import { listRevisions } from "../../../src/server/trips/revisions.js";
import { call, ok, revisionCount, setup, type Ctx } from "./helpers.js";

let ctx: Ctx;
beforeEach(async () => {
  ctx = await setup();
});
afterEach(async () => {
  await ctx.close();
});

const T = "dublino-2026";

describe("history tools", () => {
  it("lists newest first, respects limit, reverts the latest change", async () => {
    const original = loadPlan(ctx.db, T)!;
    await ok(ctx.client, "update_trip", { summary: "Primo titolo", tripId: T, title: "Dublino A" });
    const afterFirst = loadPlan(ctx.db, T)!;
    await ok(ctx.client, "update_trip", { summary: "Secondo titolo", tripId: T, title: "Dublino B" });

    const revs = await ok(ctx.client, "list_revisions", { tripId: T });
    expect(revs.map((r: any) => r.summary).slice(0, 2)).toEqual(["Secondo titolo", "Primo titolo"]);
    expect(revs[0]).toEqual({ id: expect.any(Number), createdAt: expect.any(String), actor: "llm:antonio", summary: "Secondo titolo" });
    expect(revs.length).toBe(3);
    expect(await ok(ctx.client, "list_revisions", { tripId: T, limit: 1 })).toHaveLength(1);
    expect((await call(ctx.client, "list_revisions", { tripId: T, limit: 51 })).isError).toBe(true);

    const res = await ok(ctx.client, "revert_to_revision", { tripId: T, revisionId: revs[0].id });
    expect(res.ok).toBe(true);
    expect(res.summary).toContain("Secondo titolo");
    expect(loadPlan(ctx.db, T)).toEqual(afterFirst);
    expect(afterFirst).not.toEqual(original);
    expect(listRevisions(ctx.db, T)[0]!.actor).toBe("llm:antonio");
  });

  it("the creation revision cannot be restored, in Italian", async () => {
    const revs = await ok(ctx.client, "list_revisions", { tripId: T });
    const creation = revs[revs.length - 1];
    const n = revisionCount(ctx.db);
    const r = await call(ctx.client, "revert_to_revision", { tripId: T, revisionId: creation.id });
    expect(r.isError).toBe(true);
    expect(r.text).toBe("Non si può ripristinare la revisione di creazione");
    expect(revisionCount(ctx.db)).toBe(n);
  });

  it("unknown trip or revision gives Italian errors", async () => {
    expect((await call(ctx.client, "list_revisions", { tripId: "nope" })).text).toBe("Viaggio non trovato");
    expect((await call(ctx.client, "revert_to_revision", { tripId: T, revisionId: 999999 })).text).toBe("Revisione non trovata");
  });

  it("annotations", async () => {
    const { tools } = await ctx.client.listTools();
    expect(tools.find((t) => t.name === "list_revisions")!.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((t) => t.name === "revert_to_revision")!.annotations?.destructiveHint).toBe(true);
  });
});
