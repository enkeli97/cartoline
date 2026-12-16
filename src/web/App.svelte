<script lang="ts">
  import { parseHash, type Route } from "./lib/router.js";

  let route: Route = $state(parseHash(location.hash));
</script>

<svelte:window onhashchange={() => (route = parseHash(location.hash))} />

<main>
  <h1>Viaggi</h1>
  <p>{route.name}</p>
</main>
