<script lang="ts">
  import { parseHash, type Route } from "./lib/router.js";
  import TripList from "./views/TripList.svelte";
  import TripShell from "./views/TripShell.svelte";

  let route: Route = $state(parseHash(location.hash));
</script>

<svelte:window onhashchange={() => (route = parseHash(location.hash))} />

{#if route.name === "trips"}
  <TripList />
{:else}
  {#key route.tripId}
    <TripShell tripId={route.tripId} section={route.section} />
  {/key}
{/if}
