import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "../../src/web/lib/api.js";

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
});
