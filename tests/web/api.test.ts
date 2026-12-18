import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, errorMessage, isUnreachable, loadErrorKind, watchReachability } from "../../src/web/lib/api.js";

function mockFetch(status: number, body?: unknown) {
  const f = vi.fn(async () => new Response(body === undefined ? null : JSON.stringify(body), { status }));
  vi.stubGlobal("fetch", f);
  return f;
}
afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("throws ApiError with the server message", async () => {
    mockFetch(404, { error: "Viaggio non trovato" });
    const err = await api.trip("x").catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(404);
    expect(err.message).toBe("Viaggio non trovato");
  });
  it("falls back to an Italian message on non-JSON errors", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("boom", { status: 502 })));
    const err = await api.me().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(502);
    expect(err.message).toBeTruthy();
  });
  it("sends JSON and handles 204", async () => {
    const f = mockFetch(204);
    await expect(api.setCheck("t", "s", true, "2026-05-01T10:00:00Z")).resolves.toBeUndefined();
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/trips/t/checks/s");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ done: true, doneAt: "2026-05-01T10:00:00Z" });
  });
  it("encodes path segments and posts notes", async () => {
    const f = mockFetch(201, { id: "n" });
    const note = { id: "n", stopId: null, body: "ciao", createdAt: "2026-05-01T10:00:00Z" };
    await api.addNote("t", note);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/trips/t/notes");
    expect(JSON.parse(init.body as string)).toEqual(note);
    mockFetch(200, {});
    await api.restore("t", 3);
    await api.setDayStops("t", "d/1", ["a"]);
  });
  it("marks every write as same-origin JSON, including the bodiless restore and delete", async () => {
    const f = mockFetch(200, {});
    await api.restore("t", 3);
    await api.deleteStop("t", "s");
    await api.addNote("t", { id: "n", stopId: null, body: "x", createdAt: "2026-05-01T10:00:00Z" });
    for (const call of f.mock.calls as unknown as [string, RequestInit][]) {
      const headers = new Headers(call[1].headers);
      expect(headers.get("Content-Type")).toBe("application/json");
      expect(call[1].credentials).toBe("same-origin");
    }
  });
  it("gives up on a request that never answers with an Italian error", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (_url: string, init: RequestInit) =>
            new Promise((_res, rej) => init.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))),
        ),
      );
      const p = api.trips().catch((e) => e);
      await vi.advanceTimersByTimeAsync(15_000);
      const err = await p;
      expect(err).toBeInstanceOf(ApiError);
      expect(err.message).toBe("Il server non risponde, riprova");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("reachability", () => {
  afterEach(() => watchReachability(() => {}));

  it("only network failures and gateway errors mean the server cannot be reached", async () => {
    const seen: boolean[] = [];
    watchReachability((ok) => seen.push(ok));
    for (const status of [502, 503, 504, 401, 404, 500]) {
      mockFetch(status, {});
      await api.me().catch(() => {});
    }
    mockFetch(200, {});
    await api.me();
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    const err = await api.me().catch((e) => e);
    expect(seen).toEqual([false, false, false, true, true, true, true, false]);
    expect(isUnreachable(err)).toBe(true);
    expect(err.message).toBe("Errore di rete, riprova");
    expect(isUnreachable(new Error("bug"))).toBe(false);
  });
});

describe("reachability with overlapping requests", () => {
  afterEach(() => watchReachability(() => {}));
  function overlapping() {
    const seen: boolean[] = [];
    watchReachability((ok) => seen.push(ok));
    const pending: { ok: () => void; fail: () => void }[] = [];
    vi.stubGlobal("fetch", () => new Promise((res, rej) => pending.push({ ok: () => res(new Response("{}")), fail: () => rej(new TypeError("Failed to fetch")) })));
    const calls = [api.me(), api.me()].map((p) => p.catch(() => {}));
    return { seen, pending, calls };
  }
  it("a request from a dead connection says nothing once a later one was answered", async () => {
    const { seen, pending, calls } = overlapping();
    pending[1]!.ok();
    await calls[1];
    pending[0]!.fail();
    await calls[0];
    expect(seen).toEqual([true]);
  });
  it("a request that started after the last answer does", async () => {
    const { seen, pending, calls } = overlapping();
    pending[0]!.ok();
    await calls[0];
    pending[1]!.fail();
    await calls[1];
    expect(seen).toEqual([true, false]);
  });
});

describe("loadErrorKind", () => {
  it("is missing for a 404", () => {
    expect(loadErrorKind(new ApiError(404, "x"))).toBe("missing");
  });
  it("is network for a timeout, a server error or a plain Error", () => {
    expect(loadErrorKind(new ApiError(0, "Il server non risponde, riprova"))).toBe("network");
    expect(loadErrorKind(new ApiError(502, "Errore di rete, riprova"))).toBe("network");
    expect(loadErrorKind(new Error("x"))).toBe("network");
    expect(loadErrorKind(new TypeError("Failed to fetch"))).toBe("network");
  });
});

describe("errorMessage", () => {
  it("shows the server's Italian message", () => {
    expect(errorMessage(new ApiError(409, "Le tappe sono cambiate"))).toBe("Le tappe sono cambiate");
  });
  it("never shows the browser's own English text", () => {
    expect(errorMessage(new TypeError("Failed to fetch"))).toBe("Errore di rete, riprova");
    expect(errorMessage("boom")).toBe("Errore di rete, riprova");
    expect(errorMessage(new DOMException("The quota has been exceeded."), "Impossibile salvare")).toBe("Impossibile salvare");
  });
  it("is Italian when the server cannot be reached", async () => {
    const failure = () => api.trips().then(() => "", errorMessage);
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    expect(await failure()).toBe("Errore di rete, riprova");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>Bad Gateway</html>", { status: 502 })));
    expect(await failure()).toBe("Errore di rete, riprova");
  });
});
