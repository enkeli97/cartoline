import { writable } from "svelte/store";
import type { TripDoc } from "../../shared/trip.js";
import { ApiError, isUnreachable, type api, type TripSummary } from "./api.js";
import type { UserInfo } from "./editing.js";
import type { OfflineStorage } from "./offline-storage.js";
import { applyEntries, bySendOrder, checkKey, noteKey, sendFailure, type OutboxEntry } from "./outbox.js";

/** A server answer and when it was read: `savedAt` is the time in the offline banner. */
export type Loaded<T> = {
  value: T;
  savedAt: string;
  /** The copy saved on this device, not an answer. */
  cached?: true;
};
/** Receives what there is to show: a first time with the saved copy if the server is slow, then its answer. */
export type Show<T> = (loaded: Loaded<T>) => void;

export type SyncDeps = {
  storage: OfflineStorage;
  api: Pick<typeof api, "me" | "users" | "trips" | "trip" | "setCheck" | "addNote">;
  now: () => Date;
  uuid: () => string;
  /** Runs `fn` in one tab at a time. */
  lock: (fn: () => Promise<void>) => Promise<void>;
  /** How long to wait for a slow server before showing the cached copy. */
  graceMs: number;
};

export const UNKNOWN_USER = "Non so ancora chi sei: riprova quando c'è connessione";

/**
 * The offline layer: cached copies of what was read, a queue for checks and notes, and the
 * connection state. Views read through it and enqueue into it; `reachable` is fed by every request.
 */
export class Sync {
  /** The server cannot be reached. */
  readonly offline = writable(false);
  /** This user's entries still in the queue, refused ones included, oldest first. */
  readonly entries = writable<OutboxEntry[]>([]);
  /** Entries of another login: refused, to ask about if `unconfirmed`, else waiting for that person. */
  readonly others = writable<OutboxEntry[]>([]);
  /** Who is using the app, as far as it knows. */
  readonly user = writable<UserInfo | null>(null);
  /** A sending round ended with entries left over. */
  readonly stalled = writable(false);
  /** Grows when the server's data may differ from the screen (back online, entry refused, a failed read to try again): views reload. */
  readonly resynced = writable(0);

  #deps: SyncDeps;
  #offline = false;
  #user: UserInfo | null = null;
  #asked = 0;
  #answered = 0;
  /** Revs just written, whose author is being asked to the server: shown as the user's, not sent yet. */
  #deciding = new Set<string>();
  #all: OutboxEntry[] = [];
  #sent: OutboxEntry[] = [];
  /** Revs this tab saw applied by the server, until `#reload` finds them gone. */
  #settled = new Set<string>();
  #sentListeners = new Set<(entries: OutboxEntry[]) => void>();
  #sending: Promise<void> | null = null;
  #again = false;
  #reads = 0;
  /** Per cache key, the read whose answer is stored. */
  #cachedRead = new Map<string, number>();
  /** Cache keys whose last read failed for the moment. */
  #missed = new Set<string>();

  constructor(deps: SyncDeps) {
    this.#deps = deps;
  }

  // ---- connection ----

  reachable(ok: boolean): void {
    if (ok === !this.#offline) return;
    this.#offline = !ok;
    this.offline.set(!ok);
    if (ok) void this.#recover();
  }

  /** A read failed and no view has its data yet: `wake` asks again. */
  get missed(): boolean {
    return this.#missed.size > 0;
  }
  /** Views read again; what they no longer show is forgotten, what fails again is marked again. */
  #askAgain(): void {
    this.#missed.clear();
    this.resynced.update((n) => n + 1);
  }

  async #recover(): Promise<void> {
    await this.flush();
    if (!this.#offline) this.#askAgain();
  }

  /** Reads the stored queue and finds out who is using the app; call once at start. */
  async start(): Promise<void> {
    await this.#recall();
    await this.wake();
  }

  /** The app came back to the foreground, the network changed, or it is time to retry. */
  async wake(): Promise<void> {
    await this.#reload(); // another tab may have changed the queue
    const wasOffline = this.#offline;
    let refused = false;
    try {
      await this.#confirm();
    } catch (e) {
      if (isUnreachable(e)) return;
      refused = e instanceof ApiError && [401, 403].includes(e.status);
      console.error("me failed", e);
    }
    await this.flush();
    // With the login refused the views would get an error page: the retry waits for a good login.
    if (this.missed && !wasOffline && !refused) this.#askAgain(); // offline, `#recover` does it
  }

  // ---- reading ----

  /**
   * Shows the server's answer. If it takes longer than the grace time (no wait when offline) the
   * cached copy is shown first, marked `cached`; if the server cannot be reached the copy is all
   * there is. A slow server is not "offline": only a failed request says that. Other errors
   * (401, 404…), and a failure with no copy to show, are thrown.
   * `finish` completes any value in the same tick in which it is shown.
   */
  async #load<T>(key: string, read: () => Promise<T>, show: Show<T>, finish: (value: T) => T = (v) => v): Promise<void> {
    const cached = this.#deps.storage.getCache<Loaded<T>>(key);
    let settled = false;
    let copied = false;
    const showCopy = (copy: Loaded<T>) => {
      copied = true;
      show({ ...copy, value: finish(copy.value), cached: true });
    };
    const early = async () => {
      const copy = await cached;
      if (copy && !settled) showCopy(copy);
    };
    const timer = setTimeout(() => void early(), this.#offline ? 0 : this.#deps.graceMs);
    try {
      await this.#fresh(key, read, (loaded) => {
        settled = true;
        show(loaded);
      }, finish);
    } catch (e) {
      settled = true;
      if (!isUnreachable(e)) throw e;
      const copy = await cached;
      if (!copy) throw e;
      if (!copied) showCopy(copy);
    } finally {
      clearTimeout(timer);
    }
  }

  async #fresh<T>(key: string, read: () => Promise<T>, show: Show<T>, finish: (value: T) => T = (v) => v): Promise<void> {
    const turn = ++this.#reads;
    let answer: T;
    try {
      answer = await read();
    } catch (e) {
      const final = e instanceof ApiError && e.status >= 400 && e.status < 500;
      if (!final && turn > (this.#cachedRead.get(key) ?? 0)) this.#missed.add(key);
      throw e;
    }
    const value = finish(answer);
    const loaded = { value, savedAt: this.#deps.now().toISOString() };
    show(loaded);
    if (turn < (this.#cachedRead.get(key) ?? 0)) return; // a later read is already stored
    this.#cachedRead.set(key, turn);
    this.#missed.delete(key);
    void this.#deps.storage.putCache(key, loaded); // nobody waits for the disk
  }

  trips(show: Show<TripSummary[]>): Promise<void> {
    return this.#load("trips", () => this.#deps.api.trips(), show);
  }
  users(show: Show<UserInfo[]>): Promise<void> {
    return this.#load("users", () => this.#deps.api.users(), show);
  }

  /** Entries sent while the request was under way are applied again: the answer may predate them. */
  #withSent(): (doc: TripDoc) => TripDoc {
    const before = this.#sent.length;
    return (doc) => applyEntries(doc, this.#sent.slice(before));
  }
  async trip(id: string, show: Show<TripDoc>): Promise<void> {
    try {
      await this.#load(`trip:${id}`, () => this.#deps.api.trip(id), show, this.#withSent());
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) void this.#deps.storage.deleteCache(`trip:${id}`);
      throw e;
    }
  }
  /** From the server only: after a change to the plan the cached copy would show the old one. */
  freshTrip(id: string, show: Show<TripDoc>): Promise<void> {
    return this.#fresh(`trip:${id}`, () => this.#deps.api.trip(id), show, this.#withSent());
  }

  // ---- identity ----

  /** Asks the server who is using the app: the login can change while the page stays open. */
  async #confirm(): Promise<UserInfo> {
    const turn = ++this.#asked;
    const me = await this.#deps.api.me();
    if (turn < this.#answered) return me; // a later question was answered first
    this.#answered = turn;
    this.#setUser(me);
    void this.#deps.storage.putCache("me", me);
    return me;
  }
  /** The last login seen on this device, until the server says who it is now. */
  async #recall(): Promise<void> {
    const me = await this.#deps.storage.getCache<UserInfo>("me");
    if (me && !this.#user) this.#setUser(me);
  }
  #setUser(me: UserInfo): void {
    if (this.#user?.id === me.id) return;
    this.#user = me;
    this.user.set(me);
    this.#publish();
  }

  // ---- queue ----

  /** `seenAt` is the `doneAt` of the check being toggled: this write comes after it, whatever the clocks say. */
  toggleCheck(tripId: string, stop: { id: string; title: string }, done: boolean, seenAt?: string): Promise<void> {
    const now = this.#deps.now().toISOString();
    const at = seenAt && Date.parse(seenAt) > Date.parse(now) ? seenAt : now;
    return this.#enqueue((me, rev) => ({
      kind: "check", key: checkKey(me.id, tripId, stop.id), rev, userId: me.id, userName: me.name, tripId, stopId: stop.id, title: stop.title, at, done,
    }));
  }
  addNote(tripId: string, stop: { id: string; title: string }, body: string): Promise<void> {
    const at = this.#deps.now().toISOString();
    return this.#enqueue((me, rev) => ({
      kind: "note", key: noteKey(rev), rev, userId: me.id, userName: me.name, tripId, stopId: stop.id, title: stop.title, at, noteId: rev, body,
    }));
  }
  /** Resolves once the entry is stored; finding out who wrote it and sending go on by themselves. */
  async #enqueue(make: (me: UserInfo, rev: string) => OutboxEntry): Promise<void> {
    const asked = this.#offline
      ? null
      : this.#confirm().catch((e) => {
          if (!isUnreachable(e)) console.error("me failed", e);
          return null;
        });
    if (!this.#user) await this.#recall();
    if (!this.#user) await asked;
    if (!this.#user) throw new ApiError(0, UNKNOWN_USER);
    const entry: OutboxEntry = { ...make(this.#user, this.#deps.uuid()), unconfirmed: true };
    if (asked) this.#deciding.add(entry.rev);
    await this.#deps.storage.putEntry(entry);
    await this.#reload();
    void this.#sendNew(entry, asked);
  }
  async #sendNew(entry: OutboxEntry, asked: Promise<UserInfo | null> | null): Promise<void> {
    try {
      const me = await asked;
      if (me) await this.#attribute(entry.rev, me);
    } catch (e) {
      console.error("entry not attributed", e);
    } finally {
      this.#deciding.delete(entry.rev);
      this.#publish();
    }
    await this.flush();
  }
  /** Writes down who an entry belongs to, for certain. */
  async #attribute(rev: string, me: UserInfo): Promise<void> {
    const { storage } = this.#deps;
    const all = await storage.entries();
    const entry = all.find((e) => e.rev === rev);
    if (!entry) return; // replaced by a newer toggle
    const { unconfirmed: _, ...rest } = entry;
    const key = entry.kind === "check" ? checkKey(me.id, entry.tripId, entry.stopId) : entry.key;
    const newer = all.some((e) => e.key === key && e.rev !== rev && bySendOrder(e, entry) > 0);
    await storage.settleEntry(entry.key, rev, newer ? null : ({ ...rest, key, userId: me.id, userName: me.name } as OutboxEntry));
    await this.#reload();
  }
  /** The person signed in says that an entry of `others` is theirs… */
  async claim(entry: OutboxEntry): Promise<void> {
    if (this.#user) await this.#attribute(entry.rev, this.#user);
    await this.flush();
  }
  /** …or that it belongs to the other one: it waits for their login. */
  leave(entry: OutboxEntry): Promise<void> {
    return this.#attribute(entry.rev, { id: entry.userId, name: entry.userName });
  }
  /** Takes a refused entry off the screen. */
  async dismiss(entry: OutboxEntry): Promise<void> {
    await this.#deps.storage.settleEntry(entry.key, entry.rev, null);
    await this.#reload();
  }

  /** Called with entries the server has accepted, before they leave `entries`. */
  onSent(fn: (entries: OutboxEntry[]) => void): () => void {
    this.#sentListeners.add(fn);
    return () => this.#sentListeners.delete(fn);
  }

  /**
   * Re-reads the queue. Only what this tab saw accepted counts as sent; an entry that is gone for
   * another reason (older than the stored check, sent by another tab, storage cleaned) makes the views ask the server.
   */
  async #reload(): Promise<void> {
    const all = (await this.#deps.storage.entries()).sort(bySendOrder);
    const held = new Set(all.flatMap((e) => [e.key, e.rev]));
    const gone = this.#all.filter((e) => e.refused === undefined && !held.has(e.key) && !held.has(e.rev));
    const sent = gone.filter((e) => this.#settled.delete(e.rev));
    this.#all = all;
    if (sent.length > 0) {
      this.#sent.push(...sent);
      for (const fn of this.#sentListeners) fn(sent);
    }
    this.#publish();
    for (const id of new Set(sent.map((e) => e.tripId)))
      void this.#deps.storage.updateCache<Loaded<TripDoc>>(`trip:${id}`, (c) => ({ ...c, value: applyEntries(c.value, sent) }));
    if (gone.length > sent.length) this.#askAgain();
  }
  #publish(): void {
    const own = (e: OutboxEntry) => e.userId === this.#user?.id || this.#deciding.has(e.rev);
    this.entries.set(this.#all.filter(own));
    this.others.set(this.#user ? this.#all.filter((e) => !own(e)) : []);
  }

  /** Sends what can be sent. A call during a round adds another round after it. */
  flush(): Promise<void> {
    this.#again = true;
    return (this.#sending ??= this.#rounds());
  }
  async #rounds(): Promise<void> {
    try {
      while (this.#again) {
        this.#again = false;
        await this.#deps.lock(() => this.#round());
      }
    } catch (e) {
      console.error("sending the queue failed", e);
    } finally {
      this.#sending = null;
    }
  }

  async #round(): Promise<void> {
    const { storage, api } = this.#deps;
    const tried = new Set<string>();
    const pending = async (userId?: string) =>
      (await storage.entries())
        .filter((e) => e.refused === undefined && !this.#deciding.has(e.rev) && (userId === undefined || e.userId === userId))
        .sort(bySendOrder);
    if ((await pending()).length === 0) return this.stalled.set(false);

    let me: UserInfo;
    try {
      // Asked every time: the server signs an entry with the login of the moment, not with its author.
      me = await this.#confirm();
    } catch (e) {
      if (!isUnreachable(e)) console.error("me failed, queue not sent", e);
      return this.stalled.set(true);
    }

    for (;;) {
      const next = (await pending(me.id)).find((e) => !tried.has(e.rev));
      if (!next) break;
      tried.add(next.rev);
      try {
        if (await this.#send(next)) this.#settled.add(next.rev);
        await storage.settleEntry(next.key, next.rev, null);
      } catch (e) {
        const what = sendFailure(e);
        if (!isUnreachable(e)) console.error("queued entry not accepted", e);
        if (what === "stop") break;
        if (what === "refused") {
          await storage.settleEntry(next.key, next.rev, { ...next, refused: (e as ApiError).message });
          this.#askAgain();
        }
      }
      await this.#reload();
    }
    this.stalled.set((await pending(me.id)).length > 0);
  }

  /** False if the server kept something newer: the entry is over, but its content is not on the server. */
  async #send(e: OutboxEntry): Promise<boolean> {
    const { api } = this.#deps;
    if (e.kind === "check") return (await api.setCheck(e.tripId, e.stopId, e.done, e.at)) === undefined;
    await api.addNote(e.tripId, { id: e.noteId, stopId: e.stopId, body: e.body, createdAt: e.at });
    return true;
  }
}
