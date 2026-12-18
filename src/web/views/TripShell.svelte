<script lang="ts">
  import { onMount, setContext, tick, untrack, type Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import type { TripDoc } from "../../shared/trip.js";
  import { ApiError, errorMessage, isUnreachable, loadErrorKind } from "../lib/api.js";
  import { holdReload } from "../lib/app-update.js";
  import { sync } from "../lib/offline.js";
  import { applyEntries } from "../lib/outbox.js";
  import type { Loaded } from "../lib/sync.js";
  import { progress } from "../lib/format.js";
  import { toHash } from "../lib/router.js";
  import { applyTheme, clearTheme } from "../lib/theme.js";
  import { localISODate } from "../lib/home.js";
  import { activeTab, dayEntries, landingSection, phoneTabs, sectionTitle, type PhoneTab } from "../lib/navigation.js";
  import Sidebar from "../components/Sidebar.svelte";
  import TopBar from "../components/TopBar.svelte";
  import TabBar from "../components/TabBar.svelte";
  import NavSheet from "../components/NavSheet.svelte";
  import TripHeader from "../components/TripHeader.svelte";
  import Lightbox from "../components/Lightbox.svelte";
  import StateBox from "../components/StateBox.svelte";
  import OfflineBar from "../components/OfflineBar.svelte";
  import DayView from "./DayView.svelte";
  import GuideFood from "./GuideFood.svelte";
  import GuideArt from "./GuideArt.svelte";
  import GuideHistory from "./GuideHistory.svelte";
  import GuideTips from "./GuideTips.svelte";
  import InfoView from "./InfoView.svelte";
  import DiaryView from "./DiaryView.svelte";
  import HistoryView from "./HistoryView.svelte";
  import type { UserInfo } from "../lib/editing.js";

  let { tripId: routeTripId, section }: { tripId: string; section: string } = $props();
  // Fixed for the life of the shell (App makes a new one per trip). Props stay live after unmount:
  // a write that ends once another trip is open must still refresh the trip it was made for.
  const tripId = untrack(() => routeTripId);

  const { entries, resynced } = sync;
  // What the server last said (or the saved copy of it), and the same with this user's checks and
  // notes still to be sent on top: the screen shows the second.
  let base = $state.raw(null as Loaded<TripDoc> | null);
  const trip = $derived(base && applyEntries(base.value, $entries));
  // A trip that does not exist (404) is "missing" and offers no retry; anything else is "network".
  let loadError = $state(null as { kind: "missing" | "network"; message: string } | null);
  let users = $state([] as UserInfo[]);
  // Bumped after every successful refresh so the history list reloads.
  let version = $state(0);
  let lightbox = $state(null as { src: string; caption: string } | null);
  let focusStop = $state(null as string | null);

  setContext("cartoline:motif", () => trip?.theme.motif);

  // Desktop third column. A view that has something for it (the day view: map, later the stop
  // panel) hands over a snippet; the shell renders it in <aside> and switches to the 3-column grid.
  let asideContent = $state(null as Snippet | null);
  setContext("cartoline:aside", (s: Snippet | null) => (asideContent = s));

  let focusTimer: ReturnType<typeof setTimeout> | undefined;

  onMount(() => {
    load();
    loadUsers();
    const offSent = sync.onSent((sent) => {
      if (base) base = { ...base, value: applyEntries(base.value, sent) };
    });
    return () => {
      offSent();
      clearTimeout(focusTimer);
      clearTimeout(toastTimer);
    };
  });

  /** Single source of truth: re-read the trip doc after any change to the plan. */
  async function refresh() {
    const read = ++reads;
    try {
      await sync.freshTrip(tripId, (l) => show(read, l));
    } catch (e) {
      if (read > shown) failed = true;
      throw e;
    }
  }
  // Reads can overlap (back online while an edit is saved): an older one never replaces a newer one.
  let reads = 0;
  let shown = 0;
  // A read newer than what is on the screen failed: the notice stays until one goes well.
  let failed = $state(false);
  function show(read: number, loaded: Loaded<TripDoc>) {
    if (read < shown) return;
    shown = read;
    base = loaded;
    if (!loaded.cached) failed = false;
    version++;
  }
  // Back online, or an entry was refused: the server may know more than the screen.
  let seenSync = $resynced;
  $effect(() => {
    if ($resynced === seenSync) return;
    seenSync = $resynced;
    untrack(() => {
      void load(true);
      if (users.length === 0) loadUsers();
    });
  });

  function loadUsers() {
    sync.users((u) => (users = u.value)).catch((e) => console.error("users failed", e));
  }

  /** In the background an error already on the screen stays until there is something better. */
  async function load(background = false) {
    if (!base && !background) loadError = null;
    const read = ++reads;
    let fresh = false;
    try {
      await sync.trip(tripId, (l) => {
        fresh = !l.cached;
        // What is on the screen is at least as new as the saved copy.
        if (!l.cached || !base) show(read, l);
      });
      loadError = null;
    } catch (e) {
      console.error("trip load failed", e);
      // A reload in the background that fails for the moment leaves the page as it is.
      if (base && !(e instanceof ApiError && [401, 403, 404].includes(e.status))) return;
      const kind = loadErrorKind(e);
      // A 4xx carries a meaningful Italian message from the server; a timeout, a 5xx (or the dev
      // proxy with the API down) and fetch()'s own English TypeError get one plain hint.
      const client = e instanceof ApiError && e.status >= 400 && e.status < 500;
      const message = client
        ? e.message
        : isUnreachable(e)
          ? "Non è ancora salvato su questo dispositivo: controlla la connessione e riprova."
          : "Controlla la connessione e riprova.";
      loadError = { kind, message };
    } finally {
      if (!fresh && read >= shown) failed = true;
    }
  }

  /** Unknown section (e.g. a deleted day): desktop opens the first day, the phone opens the Giorni sheet. */
  function toDays() {
    if (desktop.current) {
      if (days[0]) go(days[0].id);
    } else {
      sheet = "giorni";
    }
  }

  // The theme goes on <html> so the page background, iOS overscroll and the
  // status bar colour follow the trip; it is removed when leaving the trip.
  const theme = $derived(trip?.theme); // the same object after a check, so the effect does not run again
  $effect(() => {
    if (!theme) return;
    const root = document.documentElement;
    const { primaryDeep } = applyTheme(root, theme);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    const before = meta?.content;
    meta?.setAttribute("content", primaryDeep);
    return () => {
      clearTheme(root);
      if (meta && before !== undefined) meta.content = before;
    };
  });
  $effect(() => {
    document.title = trip ? trip.title : "Cartoline";
    return () => {
      document.title = "Cartoline";
    };
  });

  // Desktop (>= 1024px) navigates from the sidebar; phone and tablet from the top bar, tab bar and sheets.
  const desktop = new MediaQuery("min-width: 1024px");
  // The device's local date, read again when the app comes back to the foreground (past midnight).
  let today = $state(localISODate());
  function refreshToday() {
    if (document.visibilityState === "visible") today = localISODate();
  }

  const days = $derived(dayEntries(trip?.days ?? []));
  const prog = $derived(trip ? progress(trip) : { done: 0, total: 0 });
  const tabs = $derived(phoneTabs(trip?.days ?? [], today));
  let sheet = $state(null as "giorni" | "guida" | "altro" | null);
  const tab = $derived(sheet ?? activeTab(section, trip?.days ?? [], today));
  const current = $derived(trip ? sectionTitle(section, trip.days) || trip.title : "");

  // "today" is resolved once the days are known and replaced in the URL, so Back does not bounce.
  $effect(() => {
    if (!trip || section !== "today") return;
    location.replace(toHash({ name: "trip", tripId, section: landingSection(trip.days, today) }));
  });
  // Sheets belong to the phone layout: drop an open one when the window grows to desktop.
  $effect(() => {
    if (desktop.current) sheet = null;
  });
  // Any navigation (a pick, Back, a jump) closes the sheet.
  $effect(() => {
    void section;
    sheet = null;
  });

  function pickTab(t: PhoneTab) {
    if (t === "oggi") {
      sheet = null;
      if (trip) go(landingSection(trip.days, today));
    } else {
      sheet = t;
    }
  }
  function pickFromSheet(id: string) {
    sheet = null;
    go(id);
  }

  function go(id: string) {
    location.hash = toHash({ name: "trip", tripId, section: id });
    window.scrollTo({ top: 0 });
  }
  function home() {
    sheet = null;
    location.hash = toHash({ name: "trips" });
  }
  function jump(dayId: string, stopId: string) {
    go(`day:${dayId}`);
    focusStop = null;
    tick().then(() => {
      focusStop = stopId;
      clearTimeout(focusTimer);
      focusTimer = setTimeout(() => (focusStop = null), 2000);
    });
  }

  let toast = $state("");
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function showToast(msg: string) {
    toast = msg;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (toast = ""), 3500);
  }

  // The queue stores the check and shows it at once; it sends it now or when the server is back.
  function toggleCheck(stopId: string, done: boolean) {
    const stop = trip?.days.flatMap((d) => d.stops).find((s) => s.id === stopId);
    if (!trip || !stop) return;
    const seenAt = trip.checks.find((c) => c.stopId === stopId)?.doneAt;
    const release = holdReload();
    sync.toggleCheck(tripId, stop, done, seenAt).catch((e) => {
      console.error("check not stored", e);
      showToast(errorMessage(e, "Impossibile salvare la spunta, riprova"));
    }).finally(release);
  }

  // Delegated on the whole shell, not just <main>: the desktop stop panel lives in the aside.
  function onImageClick(e: MouseEvent) {
    const img = (e.target as HTMLElement).closest<HTMLImageElement>(".img-frame img.loaded");
    // Stop card images open the stop detail instead; zoom lives in the detail.
    if (img && !img.closest(".stop-card")) lightbox = { src: img.src, caption: img.getAttribute("data-cap") || img.alt };
  }

  const dayId = $derived(section.startsWith("day:") ? section.slice(4) : null);
  const day = $derived(trip?.days.find((d) => d.id === dayId) ?? null);
</script>

<svelte:document onvisibilitychange={refreshToday} />

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div class="trip-shell" onclick={onImageClick} class:has-aside={desktop.current && !!asideContent && !!trip && !loadError}>
  {#if loadError}
    <main class="trip-error">
      {#if loadError.kind === "missing"}
        <StateBox title="Viaggio non trovato" role="alert">
          <p>Questo viaggio non esiste più o il link è sbagliato.</p>
          {#snippet actions()}<button type="button" class="btn-primary" onclick={home}>← Tutti i viaggi</button>{/snippet}
        </StateBox>
      {:else}
        <StateBox title="Non riesco a caricare il viaggio" role="alert">
          <p>{loadError.message}</p>
          {#snippet actions()}
            <button type="button" class="btn-primary" onclick={() => load()}>Riprova</button>
            <button type="button" class="btn-ghost" onclick={home}>← Tutti i viaggi</button>
          {/snippet}
        </StateBox>
      {/if}
    </main>
  {:else if !trip}
    <div class="skeleton skeleton-bar" aria-hidden="true"></div>
    <main class="trip-content" aria-busy="true">
      <p class="visually-hidden" role="status">Caricamento del viaggio…</p>
      <div class="skeleton skeleton-card" aria-hidden="true"></div>
    </main>
  {:else}
    {#if desktop.current}
      <div class="trip-sidebar">
        <Sidebar {trip} {section} done={prog.done} total={prog.total} {today} onselect={go} onhome={home} />
      </div>
    {:else}
      <div class="trip-topbar">
        <TopBar title={trip.title} {current} done={prog.done} total={prog.total} />
      </div>
    {/if}

    <main class="trip-content">
      {#if desktop.current}<TripHeader {trip} {today} diary={section === "diary"} />{/if}
      <OfflineBar savedAt={base?.savedAt ?? ""} waiting={!!base?.cached} {failed} />
      {#if section === "today"}
        <p class="visually-hidden" role="status">Apertura del giorno di oggi…</p>
      {:else if day}
        {#key day.id}
          <DayView {tripId} days={trip.days} notes={trip.notes} {users} {day} homeBase={trip.homeBase} checks={trip.checks} {focusStop} ontoggle={toggleCheck} onchanged={refresh} onerror={showToast} />
        {/key}
      {:else if section === "food"}
        <GuideFood guide={trip.guide} />
      {:else if section === "art"}
        <GuideArt guide={trip.guide} />
      {:else if section === "history"}
        <GuideHistory guide={trip.guide} days={trip.days} onjump={jump} />
      {:else if section === "tips"}
        <GuideTips guide={trip.guide} />
      {:else if section === "info"}
        <InfoView {trip} />
      {:else if section === "diary"}
        <DiaryView {trip} {users} />
      {:else if section === "history-log"}
        <HistoryView {tripId} {users} {version} onchanged={refresh} />
      {:else}
        {#snippet toDaysButton()}<button type="button" class="btn-primary" onclick={toDays}>Vai ai giorni</button>{/snippet}
        <StateBox title="Sezione non trovata" actions={days.length > 0 ? toDaysButton : undefined}>
          <p>Questa pagina del viaggio non esiste, forse il giorno è stato spostato o eliminato.</p>
        </StateBox>
      {/if}
    </main>

    {#if desktop.current && asideContent}
      <aside class="trip-aside" aria-label="Mappa e dettaglio">{@render asideContent()}</aside>
    {/if}

    {#if !desktop.current}
      <TabBar {tabs} active={tab} open={sheet} onpick={pickTab} />
      {#if sheet}
        <NavSheet kind={sheet} {days} {section} onselect={pickFromSheet} onhome={home} onclose={() => (sheet = null)} />
      {/if}
    {/if}
    {#if toast}<div class="toast" role="alert">{toast}</div>{/if}
    {#if lightbox}
      <Lightbox src={lightbox.src} caption={lightbox.caption} onclose={() => (lightbox = null)} />
    {/if}
  {/if}
</div>
