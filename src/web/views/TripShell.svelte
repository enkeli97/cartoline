<script lang="ts">
  import { onMount, setContext, tick } from "svelte";
  import type { TripDoc } from "../../shared/trip.js";
  import { api } from "../lib/api.js";
  import { formatDayChip, progress } from "../lib/format.js";
  import { applyCheck, createCheckSequencer, revertCheck } from "../lib/checks.js";
  import { toHash } from "../lib/router.js";
  import { applyTheme, clearTheme } from "../lib/theme.js";
  import Navbar from "../components/Navbar.svelte";
  import ChipBar from "../components/ChipBar.svelte";
  import Drawer from "../components/Drawer.svelte";
  import Hero from "../components/Hero.svelte";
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
  let error = $state("");
  let users = $state([] as UserInfo[]);
  // Bumped after every successful refresh so the history list reloads.
  let version = $state(0);
  let drawerOpen = $state(false);
  let lightbox = $state(null as { src: string; caption: string } | null);
  let focusStop = $state(null as string | null);

  setContext("viaggi:motif", () => trip?.theme.motif);

  let meId = $state("");
  const sequencer = createCheckSequencer();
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
    error = "";
    try {
      trip = await api.trip(tripId);
    } catch (e) {
      error = e instanceof Error ? e.message : "Errore di rete, riprova";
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
    document.title = trip ? trip.title : "Viaggi";
    return () => {
      document.title = "Viaggi";
    };
  });

  const GUIDE = [
    { id: "food", label: "Cibo" },
    { id: "art", label: "Arte" },
    { id: "history", label: "Storia" },
    { id: "tips", label: "Tips" },
    { id: "info", label: "Info" },
    { id: "diary", label: "Diario" },
    { id: "history-log", label: "Storico" },
  ];
  const GUIDE_LONG: Record<string, string> = {
    food: "Cibo tipico",
    art: "Arte & Musei",
    history: "Storia",
    tips: "Tips & Curiosità",
    info: "Info & Prenotazioni",
    diary: "Diario",
    "history-log": "Storico modifiche",
  };

  const days = $derived((trip?.days ?? []).map((d) => ({ id: `day:${d.id}`, label: formatDayChip(d) })));
  const dayLong = $derived((trip?.days ?? []).map((d) => ({ id: `day:${d.id}`, label: `${formatDayChip(d)} · ${d.title}` })));
  const chips = $derived([...days, ...GUIDE]);
  const prog = $derived(trip ? progress(trip) : { done: 0, total: 0 });

  function go(id: string) {
    drawerOpen = false;
    location.hash = toHash({ name: "trip", tripId, section: id });
    window.scrollTo({ top: 0 });
  }
  function home() {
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

  // Optimistic check: apply locally, revert only this stop if the server refuses.
  async function toggleCheck(stopId: string, done: boolean) {
    if (!trip) return;
    const t = trip;
    const had = t.checks.find((c) => c.stopId === stopId);
    const seq = sequencer.next(stopId);
    t.checks = applyCheck(t.checks, stopId, done, { stopId, doneAt: new Date().toISOString(), doneBy: meId });
    try {
      await api.setCheck(tripId, stopId, done);
    } catch (e) {
      console.error("setCheck failed", e);
      // A newer toggle on the same stop owns the state now: leave it alone.
      if (!sequencer.isLatest(stopId, seq)) return;
      t.checks = revertCheck(t.checks, stopId, done, had);
      showToast("Impossibile salvare la spunta, riprova");
    }
  }

  function onMainClick(e: MouseEvent) {
    const img = (e.target as HTMLElement).closest<HTMLImageElement>(".img-frame img.loaded");
    if (img) lightbox = { src: img.src, caption: img.getAttribute("data-cap") || img.alt };
  }

  const dayId = $derived(section.startsWith("day:") ? section.slice(4) : null);
  const day = $derived(trip?.days.find((d) => d.id === dayId) ?? null);
</script>

<div>
  {#if error}
    <main>
      <div class="state-box" role="alert">
        <h2>Viaggio non disponibile</h2>
        <p>{error}</p>
        <div class="state-actions">
          <button type="button" class="btn-primary" onclick={load}>Riprova</button>
          <button type="button" class="btn-ghost" onclick={home}>← Tutti i viaggi</button>
        </div>
      </div>
    </main>
  {:else if !trip}
    <div class="skeleton-nav" aria-hidden="true"></div>
    <div class="skeleton skeleton-hero" aria-hidden="true"></div>
    <main aria-busy="true">
      <p class="visually-hidden" role="status">Caricamento del viaggio…</p>
      <div class="skeleton skeleton-card" aria-hidden="true"></div>
    </main>
  {:else}
    <Navbar brand={trip.title} motif={trip.theme.motif} {days} guide={GUIDE} active={section} menuOpen={drawerOpen} onselect={go} onmenu={() => (drawerOpen = !drawerOpen)} onhome={home} />
    <ChipBar items={chips} active={section} onselect={go} />
    <Drawer
      open={drawerOpen}
      title={`${trip.title} · Guida`}
      groups={[
        { label: "Itinerario", items: dayLong },
        { label: "Approfondimenti", items: GUIDE.map((g) => ({ id: g.id, label: GUIDE_LONG[g.id] ?? g.label })) },
      ]}
      active={section}
      done={prog.done}
      total={prog.total}
      onselect={go}
      onclose={() => (drawerOpen = false)}
    />
    <Hero {trip} diary={section === "diary"} done={prog.done} total={prog.total} />

    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <main onclick={onMainClick}>
      {#if day}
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
          <button type="button" class="btn-primary" onclick={() => go("info")}>Vai a Info &amp; Prenotazioni</button>
        </div>
      {/if}
    </main>

    <footer class="site-footer">{trip.title} · Antonio &amp; Francesca</footer>
    {#if toast}<div class="toast" role="alert">{toast}</div>{/if}
    {#if lightbox}
      <Lightbox src={lightbox.src} caption={lightbox.caption} onclose={() => (lightbox = null)} />
    {/if}
  {/if}
</div>
