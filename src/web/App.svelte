<script lang="ts">
  import { setContext } from "svelte";
  import { parseHash, type Route } from "./lib/router.js";
  import { LEAVE_CONFIRM, LEAVE_MESSAGE } from "./lib/editing.js";
  import TripList from "./views/TripList.svelte";
  import TripShell from "./views/TripShell.svelte";
  import ConfirmDialog from "./components/ConfirmDialog.svelte";
  import UpdateBar from "./components/UpdateBar.svelte";

  let route: Route = $state(parseHash(location.hash));

  // Leave guard: a view with unsaved edits (the stop edit form) registers a check. Every route
  // change arrives as a hashchange (links, sidebar, sheets, Back), so it is caught here. With
  // unsaved edits the page stays, the history step is undone (back for a new entry, the other way
  // for Back/Forward) and a confirmation is shown; confirming redoes the step. Each history entry
  // carries an increasing index in history.state to tell a new entry from Back/Forward.
  type Step = { hash: string; undo: number };
  let current = location.hash;
  let currentIdx = entryIndex() ?? 0;
  if (entryIndex() === undefined) markEntry(currentIdx);
  let guard: (() => boolean) | null = null;
  let pending = $state(null as Step | null);
  // The confirmed target: its hashchange passes the guard once.
  let confirmed: string | null = null;
  setContext("viaggi:leave-guard", (check: () => boolean) => {
    guard = check;
    return () => {
      if (guard === check) guard = null;
    };
  });

  function entryIndex(): number | undefined {
    const idx = (history.state as { viaggiIdx?: unknown } | null)?.viaggiIdx;
    return typeof idx === "number" ? idx : undefined;
  }
  function markEntry(idx: number) {
    history.replaceState({ ...(history.state ?? {}), viaggiIdx: idx }, "");
  }

  function onHashChange() {
    if (location.hash === current) return;
    const idx = entryIndex();
    const allowed = confirmed !== null && location.hash === confirmed;
    confirmed = null;
    if (!allowed && guard?.()) {
      // A new entry (no index yet) is undone with one step back; Back/Forward with one step the other way.
      pending = { hash: location.hash, undo: idx === undefined || idx > currentIdx ? -1 : 1 };
      history.go(pending.undo);
      return;
    }
    if (idx === undefined) markEntry(currentIdx + 1);
    currentIdx = entryIndex() ?? currentIdx;
    current = location.hash;
    route = parseHash(location.hash);
  }
  function leave() {
    const step = pending;
    pending = null;
    if (!step) return;
    confirmed = step.hash;
    history.go(-step.undo);
  }
</script>

<svelte:window onhashchange={onHashChange} />

{#if route.name === "trips"}
  <TripList />
{:else}
  {#key route.tripId}
    <TripShell tripId={route.tripId} section={route.section} />
  {/key}
{/if}
<UpdateBar />
{#if pending}
  <ConfirmDialog message={LEAVE_MESSAGE} confirmLabel={LEAVE_CONFIRM} onconfirm={leave} oncancel={() => (pending = null)} />
{/if}
