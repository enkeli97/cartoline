import { get } from "svelte/store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Worker = EventTarget & { state: string; postMessage: ReturnType<typeof vi.fn> };
const worker = (): Worker => Object.assign(new EventTarget(), { state: "installing", postMessage: vi.fn() });

let mod: typeof import("../../src/web/lib/app-update.js");
beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules(); // the module keeps the holds of the page
  mod = await import("../../src/web/lib/app-update.js");
});
afterEach(() => vi.useRealTimers());

async function setup(opts: { installed: boolean; waiting?: boolean }) {
  const waiting = opts.waiting ? worker() : null;
  const reg = Object.assign(new EventTarget(), {
    active: opts.installed ? worker() : null,
    waiting,
    installing: null as Worker | null,
    update: vi.fn(async () => {}),
  });
  const sw = Object.assign(new EventTarget(), { controller: opts.installed ? {} : null, register: vi.fn(async () => reg) });
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const reload = vi.fn();
  await mod.watchUpdates(sw as unknown as ServiceWorkerContainer, doc as unknown as Document, reload);
  return {
    reg, sw, reload,
    show(state: "visible" | "hidden") {
      doc.visibilityState = state;
      doc.dispatchEvent(new Event("visibilitychange"));
    },
    /** A new version is found, downloaded and left waiting. */
    newVersion() {
      const w = worker();
      reg.installing = w;
      reg.dispatchEvent(new Event("updatefound"));
      w.state = "installed";
      reg.waiting = w;
      w.dispatchEvent(new Event("statechange"));
      return w;
    },
    takeOver: () => sw.dispatchEvent(new Event("controllerchange")),
  };
}
const SKIP = { type: "SKIP_WAITING" };

describe("watchUpdates", () => {
  it("the first install neither reloads nor offers anything", async () => {
    const t = await setup({ installed: false });
    t.newVersion();
    t.takeOver();
    expect(t.reload).not.toHaveBeenCalled();
    expect(get(mod.updateReady)).toBe(false);
  });

  it("offers a new version and applies it when the page is hidden", async () => {
    const t = await setup({ installed: true });
    const w = t.newVersion();
    expect(get(mod.updateReady)).toBe(true);
    expect(w.postMessage).not.toHaveBeenCalled();
    t.show("hidden");
    expect(w.postMessage).toHaveBeenCalledWith(SKIP);
    expect(t.reload).not.toHaveBeenCalled();
    t.takeOver();
    expect(t.reload).toHaveBeenCalledOnce();
  });

  it("never while someone is editing; the button says so, and works afterwards", async () => {
    const t = await setup({ installed: true });
    const release = mod.holdReload();
    const w = t.newVersion();
    t.show("hidden");
    t.show("visible");
    expect(mod.applyUpdate()).toBe(false);
    expect(w.postMessage).not.toHaveBeenCalled();
    release();
    release(); // closing twice counts once
    expect(mod.applyUpdate()).toBe(true);
    expect(w.postMessage).toHaveBeenCalledWith(SKIP);
  });

  it("a version left waiting by the last session is applied at start", async () => {
    const t = await setup({ installed: true, waiting: true });
    expect(t.reg.waiting!.postMessage).toHaveBeenCalledWith(SKIP);
  });

  it("applied by another tab: no reload under the user's hands, but at the next change of visibility", async () => {
    const t = await setup({ installed: true });
    t.takeOver();
    expect(t.reload).not.toHaveBeenCalled();
    expect(get(mod.updateReady)).toBe(true);
    t.show("hidden");
    expect(t.reload).toHaveBeenCalledOnce();
  });

  it("looks for a new version on return to the foreground and every hour", async () => {
    const t = await setup({ installed: true });
    t.show("hidden");
    expect(t.reg.update).not.toHaveBeenCalled();
    t.show("visible");
    expect(t.reg.update).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3_600_000);
    expect(t.reg.update).toHaveBeenCalledTimes(2);
  });
});
