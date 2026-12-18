import { get, writable } from "svelte/store";
import { api, watchReachability } from "./api.js";
import { browserStorage } from "./offline-storage.js";
import { Sync } from "./sync.js";

/** The queue could not be written on this device: it lives only as long as the page. */
export const volatile = writable(false);

const RETRY_MS = 30_000;

/** The app's offline layer; `offline` is true while the server cannot be reached. */
export const sync = new Sync({
  storage: browserStorage({ onVolatile: () => volatile.set(true) }),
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
  // Asks the browser not to clear the saved trips and the queue when the disk fills up.
  navigator.storage?.persist?.().catch((e) => console.error("storage may be cleared by the browser", e));
  void sync.start();
}
