import { get } from "svelte/store";
import { api, watchReachability } from "./api.js";
import { browserStorage } from "./offline-storage.js";
import { Sync } from "./sync.js";

const RETRY_MS = 30_000;

/** The app's offline layer; `offline` is true while the server cannot be reached. */
export const sync = new Sync({
  storage: browserStorage(),
  api,
  now: () => new Date(),
  uuid: () => crypto.randomUUID(),
  // Two open tabs must not send the same queue together.
  lock: (fn) => (navigator.locks ? navigator.locks.request("cartoline-outbox", fn) : fn()),
  graceMs: 4000,
});
export const { offline } = sync;

/** Call once, before the app is mounted. */
export function startOffline(): void {
  watchReachability((ok) => sync.reachable(ok));
  if (!navigator.onLine) sync.reachable(false);
  window.addEventListener("offline", () => sync.reachable(false));
  window.addEventListener("online", () => void sync.wake());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void sync.wake();
  });
  setInterval(() => {
    if (document.visibilityState === "visible" && (get(offline) || get(sync.stalled))) void sync.wake();
  }, RETRY_MS);
  void sync.start();
}
