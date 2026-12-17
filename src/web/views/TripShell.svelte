<script lang="ts">
  import { onMount, setContext, tick, type Snippet } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import type { TripDoc } from "../../shared/trip.js";
  import { api, ApiError, loadErrorKind } from "../lib/api.js";
  import { progress } from "../lib/format.js";
  import { applyCheck, createCheckQueue } from "../lib/checks.js";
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
  import DayView from "./DayView.svelte";
  import GuideFood from "./GuideFood.svelte";
  import GuideArt from "./GuideArt.svelte";
  import GuideHistory from "./GuideHistory.svelte";
  import GuideTips from "./GuideTips.svelte";
  import InfoView from "./InfoView.svelte";
  import DiaryView from "./DiaryView.svelte";
  import HistoryView from "./HistoryView.svelte";
  import type { UserInfo } from "../lib/editing.js";

  let { tripId, section }: { tripId: string; section: string } = $props();

  let trip = $state(null as TripDoc | null);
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

  let meId = $state("");
  const checkQueue = createCheckQueue();
  let focusTimer: ReturnType<typeof setTimeout> | undefined;

  onMount(() => {
    load();
    api.users().then((u) => (users = u), (e) => console.error("users failed", e));
    api.me().then((m) => (meId = m.id), (e) => console.error("me failed", e));
    return () => {
      clearTimeout(focusTimer);
      clearTimeout(toastTimer);
    };
  });

  /** Single source of truth: re-read the trip doc after any write. */
  async function refresh() {
    trip = await api.trip(tripId);
    version++;
  }

  async function load() {
    loadError = null;
    try {
      trip = await api.trip(tripId);
    } catch (e) {
      console.error("trip load failed", e);
      const kind = loadErrorKind(e);
      // A 4xx carries a meaningful Italian message from the server; a timeout, a 5xx (or the dev
      // proxy with the API down) and fetch()'s own English TypeError get one plain hint.
      const client = e instanceof ApiError && e.status >= 400 && e.status < 500;
      const message = client ? e.message : "Controlla la connessione e riprova.";
      loadError = { kind, message };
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
  $effect(() => {
    if (!trip) return;
    const root = document.documentElement;
    const { primaryDeep } = applyTheme(root, trip.theme);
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

  // Optimistic check: apply locally, send per stop in order; if the latest request fails,
  // the server state is unknown, so reload the document instead of guessing a rollback.
  function toggleCheck(stopId: string, done: boolean) {
    if (!trip) return;
    trip.checks = applyCheck(trip.checks, stopId, done, { stopId, doneAt: new Date().toISOString(), doneBy: meId });
    void checkQueue.enqueue(
      stopId,
      () => api.setCheck(tripId, stopId, done),
      async (e) => {
        console.error("setCheck failed", e);
        showToast("Impossibile salvare la spunta, riprova");
        try {
          await refresh();
        } catch (err) {
          console.error("reload after setCheck failed", err);
        }
      },
    );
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
      <div class="state-box" role="alert">
        {#if loadError.kind === "missing"}
          <h2>Viaggio non trovato</h2>
          <p>Questo viaggio non esiste più o il link è sbagliato.</p>
          <div class="state-actions">
            <button type="button" class="btn-primary" onclick={home}>← Tutti i viaggi</button>
          </div>
        {:else}
          <h2>Non riesco a caricare il viaggio</h2>
          <p>{loadError.message}</p>
          <div class="state-actions">
            <button type="button" class="btn-primary" onclick={load}>Riprova</button>
            <button type="button" class="btn-ghost" onclick={home}>← Tutti i viaggi</button>
          </div>
        {/if}
      </div>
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
        <div class="state-box">
          <h2>Sezione non trovata</h2>
          <p>Questa pagina del viaggio non esiste, forse il giorno è stato spostato o eliminato.</p>
          {#if days.length > 0}
            <button type="button" class="btn-primary" onclick={toDays}>Vai ai giorni</button>
          {/if}
        </div>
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
