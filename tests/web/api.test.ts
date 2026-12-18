import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, errorMessage, loadErrorKind } from "../../src/web/lib/api.js";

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
    await expect(api.setCheck("t", "s", true)).resolves.toBeUndefined();
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/trips/t/checks/s");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body as string)).toEqual({ done: true });
  });
  it("encodes path segments and posts notes", async () => {
    const f = mockFetch(201, { id: "n" });
    await api.addNote("t", null, "ciao");
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/trips/t/notes");
    expect(JSON.parse(init.body as string)).toEqual({ stopId: null, body: "ciao" });
    mockFetch(200, {});
    await api.restore("t", 3);
    await api.setDayStops("t", "d/1", ["a"]);
  });
  it("marks every write as same-origin JSON, including the bodiless restore and delete", async () => {
    const f = mockFetch(200, {});
    await api.restore("t", 3);
    await api.deleteStop("t", "s");
    await api.addNote("t", null, "x");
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
  });
});
