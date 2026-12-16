import { describe, expect, it, vi } from "vitest";
import { createCheckQueue } from "../../src/web/lib/checks.js";


describe("createCheckQueue", () => {
  const deferred = () => {
    let resolve!: () => void;
    let reject!: (e: unknown) => void;
    const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
    return { promise, resolve, reject };
  };
  const tick = () => new Promise((r) => setTimeout(r, 0));

  it("sends requests for one stop in order, the second only after the first settles", async () => {
    const q = createCheckQueue();
    const log: string[] = [];
    const d1 = deferred();
    const p1 = q.enqueue("x", () => (log.push("send1"), d1.promise), () => void log.push("fail1"));
    const p2 = q.enqueue("x", async () => void log.push("send2"), () => void log.push("fail2"));
    await tick();
    expect(log).toEqual(["send1"]);
    d1.resolve();
    await Promise.all([p1, p2]);
    expect(log).toEqual(["send1", "send2"]);
  });

  it("different stops do not wait for each other", async () => {
    const q = createCheckQueue();
    const log: string[] = [];
    const d = deferred();
    q.enqueue("x", () => (log.push("x"), d.promise), () => {});
    q.enqueue("y", async () => void log.push("y"), () => {});
    await tick();
    expect(log).toEqual(["x", "y"]);
    d.resolve();
  });

  it("both fail: only the latest triggers the recovery", async () => {
    const q = createCheckQueue();
    const failed: string[] = [];
    const p1 = q.enqueue("x", () => Promise.reject(new Error("1")), () => void failed.push("1"));
    const p2 = q.enqueue("x", () => Promise.reject(new Error("2")), () => void failed.push("2"));
    await Promise.all([p1, p2]);
    expect(failed).toEqual(["2"]);
  });

  it("old fails, new succeeds: no recovery", async () => {
    const q = createCheckQueue();
    const failed: string[] = [];
    const p1 = q.enqueue("x", () => Promise.reject(new Error("1")), () => void failed.push("1"));
    const p2 = q.enqueue("x", () => Promise.resolve(), () => void failed.push("2"));
    await Promise.all([p1, p2]);
    expect(failed).toEqual([]);
  });

  it("a failure of a lone request triggers the recovery, and the queue keeps working", async () => {
    const q = createCheckQueue();
    const failed: string[] = [];
    await q.enqueue("x", () => Promise.reject(new Error("1")), () => void failed.push("1"));
    const sent: string[] = [];
    await q.enqueue("x", async () => void sent.push("ok"), () => void failed.push("2"));
    expect(failed).toEqual(["1"]);
    expect(sent).toEqual(["ok"]);
  });

  it("a throwing recovery callback does not block later requests for the stop", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const q = createCheckQueue();
    await q.enqueue("x", () => Promise.reject(new Error("1")), () => {
      throw new Error("callback");
    });
    const sent: string[] = [];
    await q.enqueue("x", async () => void sent.push("ok"), () => {});
    expect(sent).toEqual(["ok"]);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
