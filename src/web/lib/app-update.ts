import { writable, type Readable } from "svelte/store";

/** A new version of the app is downloaded and can be applied. */
export const updateReady = writable(false);

let holds = 0;
/** At least one hold is open. */
export const reloadHeld = writable(false);
/** While at least one hold is open the page never reloads by itself: something being written would be lost. */
export function holdReload(): () => void {
  let open = true;
  holds++;
  reloadHeld.set(true);
  return () => {
    if (open) holds--;
    open = false;
    reloadHeld.set(holds > 0);
  };
}
/** The same, for as long as `condition` is true. */
export function holdReloadWhile(condition: Readable<boolean>): void {
  let release: (() => void) | null = null;
  condition.subscribe((on) => {
    if (on) release ??= holdReload();
    else {
      release?.();
      release = null;
    }
  });
}

const UPDATE_CHECK_MS = 3_600_000;
let apply: () => void = () => {};

/** The user asked for the new version. False if something is being edited: nothing happens. */
export function applyUpdate(): boolean {
  if (holds > 0) return false;
  apply();
  return true;
}

/**
 * Registers the service worker and looks for new versions: at start, when the app comes back to the
 * foreground and every hour. A new worker waits; it takes over (with a reload) at once if it was
 * already waiting when the app opened, or when the page is hidden or shown again and nobody is
 * editing. Otherwise `updateReady` lets the user choose the moment.
 */
export async function watchUpdates(sw: ServiceWorkerContainer, doc: Document, reload: () => void): Promise<void> {
  // The first worker of a new install takes control of an open page: that is not an update.
  let controlled = !!sw.controller;
  let ready = false;
  let takenOver = false;
  let asked = false;

  const reg = await sw.register("/sw.js", { updateViaCache: "none" });

  apply = () => {
    if (takenOver) return reload();
    asked = true;
    reg.waiting?.postMessage({ type: "SKIP_WAITING" });
  };
  const offer = () => {
    ready = true;
    updateReady.set(true);
  };

  sw.addEventListener("controllerchange", () => {
    if (!controlled && !asked) {
      controlled = true;
      return;
    }
    takenOver = true;
    if (asked && holds === 0) reload();
    else offer(); // another tab applied it, or an edit started meanwhile
  });
  reg.addEventListener("updatefound", () => {
    const worker = reg.installing;
    worker?.addEventListener("statechange", () => {
      if (worker.state === "installed" && reg.active) offer();
    });
  });
  // Offline this fails, and that is fine: the next check will do.
  const check = () => void reg.update().catch((e) => console.warn("update check failed", e));
  doc.addEventListener("visibilitychange", () => {
    if (ready) applyUpdate();
    else if (doc.visibilityState === "visible") check();
  });
  setInterval(() => {
    if (doc.visibilityState === "visible") check();
  }, UPDATE_CHECK_MS);

  if (reg.waiting && reg.active) {
    offer();
    applyUpdate();
  }
}
