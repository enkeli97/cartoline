import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../src/web/lib/api.js";
import { createOrderSaver, ORDER_LOST, orderErrorMessage, REORDER_ARIA } from "../../src/web/lib/reorder.js";

/** A save or refresh that the test resolves or rejects by hand. */
function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("createOrderSaver", () => {
  it("saves a new order, then refreshes once", async () => {
    const save = vi.fn(async () => {});
    const refresh = vi.fn(async () => {});
    const failed = vi.fn();
    await createOrderSaver({ current: () => ["a", "b"], save, refresh, failed })(["b", "a"]);
    expect(save.mock.calls).toEqual([[["b", "a"]]]);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(failed).not.toHaveBeenCalled();
  });

  it("does nothing when the order did not change", async () => {
    const save = vi.fn(async () => {});
    const refresh = vi.fn(async () => {});
    await createOrderSaver({ current: () => ["a", "b"], save, refresh, failed: vi.fn() })(["a", "b"]);
    expect(save).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("never has two saves in flight: the latest order goes after the running one", async () => {
    const first = deferred();
    const save = vi.fn<(ids: string[]) => Promise<void>>(async () => {}).mockReturnValueOnce(first.promise);
    const refresh = vi.fn(async () => {});
    const request = createOrderSaver({ current: () => ["a", "b", "c"], save, refresh, failed: vi.fn() });
    const done = request(["b", "a", "c"]);
    void request(["b", "c", "a"]);
    void request(["c", "b", "a"]);
    expect(save).toHaveBeenCalledTimes(1);
    first.resolve();
    await done;
    expect(save.mock.calls.map((c) => c[0])).toEqual([["b", "a", "c"], ["c", "b", "a"]]);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("settles every request only when nothing is left to save", async () => {
    const first = deferred();
    const save = vi.fn<(ids: string[]) => Promise<void>>(async () => {}).mockReturnValueOnce(first.promise);
    const request = createOrderSaver({ current: () => ["a", "b", "c"], save, refresh: async () => {}, failed: vi.fn() });
    void request(["b", "a", "c"]);
    let settled = false;
    const second = request(["b", "c", "a"]).then(() => (settled = true));
    await flush();
    expect(settled).toBe(false);
    first.resolve();
    await second;
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("saves the way back to the starting order when a save already changed it", async () => {
    const first = deferred();
    const save = vi.fn<(ids: string[]) => Promise<void>>(async () => {}).mockReturnValueOnce(first.promise);
    const request = createOrderSaver({ current: () => ["a", "b"], save, refresh: async () => {}, failed: vi.fn() });
    const done = request(["b", "a"]);
    void request(["a", "b"]);
    first.resolve();
    await done;
    expect(save.mock.calls.map((c) => c[0])).toEqual([["b", "a"], ["a", "b"]]);
  });

  it("reports a failed save, drops what was queued and saves again later", async () => {
    const first = deferred();
    const save = vi.fn<(ids: string[]) => Promise<void>>(async () => {}).mockReturnValueOnce(first.promise);
    const refresh = vi.fn(async () => {});
    const failed = vi.fn();
    const request = createOrderSaver({ current: () => ["a", "b", "c"], save, refresh, failed });
    const done = request(["b", "a", "c"]);
    void request(["b", "c", "a"]);
    const err = new Error("offline");
    first.reject(err);
    await done;
    expect(failed.mock.calls).toEqual([[err]]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    await request(["c", "b", "a"]);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it("compares with the re-read order after a failed save that was applied anyway", async () => {
    let server = ["a", "b"];
    const save = vi.fn<(ids: string[]) => Promise<void>>(async () => {}).mockRejectedValueOnce(new Error("timeout"));
    const reload = deferred();
    const request = createOrderSaver({ current: () => server, save, refresh: () => reload.promise, failed: vi.fn() });
    const done = request(["b", "a"]);
    await flush();
    void request(["a", "b"]);
    server = ["b", "a"];
    reload.resolve();
    await done;
    expect(save.mock.calls.map((c) => c[0])).toEqual([["b", "a"], ["a", "b"]]);
  });

  it("gives one notice and does not reject when the refresh after a failed save fails too", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = vi.fn();
    const down = async () => {
      throw new Error("offline");
    };
    await createOrderSaver({ current: () => ["a", "b"], save: down, refresh: down, failed })(["b", "a"]);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
  });

  it("waits for an earlier saver of the same key, also when that one fails", async () => {
    const first = deferred();
    const log: string[] = [];
    const deps = (name: string, hold?: Promise<void>) => ({
      current: () => ["a", "b", "c"],
      save: async (ids: string[]) => {
        log.push(`${name} ${ids.join("")}`);
        await hold;
      },
      refresh: async () => {},
      failed: () => void log.push(`${name} failed`),
    });
    const old = createOrderSaver(deps("old", first.promise), "t/d")(["b", "a", "c"]);
    const other = createOrderSaver(deps("other"), "t/e")(["c", "a", "b"]);
    const late = createOrderSaver(deps("new"), "t/d");
    void late(["c", "b", "a"]);
    const done = late(["b", "c", "a"]);
    await other;
    expect(log).toEqual(["old bac", "other cab"]);
    first.reject(new Error("offline"));
    await Promise.all([old, done]);
    expect(log).toEqual(["old bac", "other cab", "old failed", "new bca"]);
  });

  it("reports a failed refresh and saves an order requested meanwhile", async () => {
    const reload = deferred();
    const save = vi.fn(async (_ids: string[]) => {});
    const refresh = vi.fn(async () => {}).mockReturnValueOnce(reload.promise);
    const failed = vi.fn();
    const request = createOrderSaver({ current: () => ["a", "b", "c"], save, refresh, failed });
    const done = request(["b", "a", "c"]);
    await flush();
    void request(["b", "c", "a"]);
    reload.reject(new Error("offline"));
    await done;
    expect(failed).toHaveBeenCalledTimes(1);
    expect(save.mock.calls.map((c) => c[0])).toEqual([["b", "a", "c"], ["b", "c", "a"]]);
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});

describe("orderErrorMessage", () => {
  it("does not claim that the order was not saved when the answer is missing", () => {
    expect(orderErrorMessage(new ApiError(0, "Il server non risponde, riprova"))).toBe(ORDER_LOST);
    expect(orderErrorMessage(new ApiError(502, "Errore di rete, riprova"))).toBe(ORDER_LOST);
  });
  it("keeps the server's reason when it refused the order", () => {
    expect(orderErrorMessage(new ApiError(409, "Le tappe sono cambiate"))).toBe("Le tappe sono cambiate");
  });
});

describe("REORDER_ARIA", () => {
  const ctx = { itemLabel: "Trinity College", zoneLabel: "Tappe", position: 2, count: 5 };
  it("announces the drag in Italian with the position", () => {
    expect(REORDER_ARIA.dragStarted(ctx)).toBe("Trinity College, posizione 2 di 5. Usa le frecce per spostare la tappa, spazio o invio per lasciarla.");
    expect(REORDER_ARIA.movedToPosition(ctx)).toBe("Trinity College spostata in posizione 2 di 5");
    expect(REORDER_ARIA.dropped(ctx)).toBe("Trinity College lasciata in posizione 2 di 5");
  });
});
