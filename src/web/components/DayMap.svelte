<script lang="ts">
  import { onMount } from "svelte";
  import L from "leaflet";
  import "leaflet/dist/leaflet.css";
  import type { Day, TripDoc } from "../../shared/trip.js";
  import { TILE_ATTRIBUTION, TILE_MAX_ZOOM, TILE_URL } from "../lib/map-tiles.js";
  import { markerState, routeLatLngs, stopMarkers } from "../lib/format.js";

  let {
    day,
    homeBase,
    checks,
    onopen,
  }: { day: Day; homeBase: TripDoc["homeBase"]; checks: { stopId: string }[]; onopen: (stopId: string) => void } = $props();

  let el: HTMLDivElement | undefined = $state();
  let tileNotice = $state(""); // tiles / map creation problems
  let geoNotice = $state(""); // geolocation problems
  let tileOk = false;
  let map: L.Map | null = null;
  let layer: L.LayerGroup | null = null;
  let here: L.CircleMarker | null = null;
  let active = $state(false); // touch: map pans with one finger after a tap

  const isTouch = typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

  function pin(label: string, cls: string): L.DivIcon {
    return L.divIcon({ className: "", html: `<div class="map-pin ${cls}">${label}</div>`, iconSize: [26, 26], iconAnchor: [13, 13] });
  }

  function fit() {
    if (!map) return;
    const pts = routeLatLngs(day, homeBase);
    if (pts.length === 0) return;
    if (pts.length === 1) map.setView(pts[0]!, 15);
    // Extra room top-left for the zoom buttons and around pins so none sits on the edge.
    else map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [64, 56], paddingBottomRight: [56, 56], maxZoom: 16 });
  }

  function draw() {
    if (!map || !layer) return;
    layer.clearLayers();
    // Route colour comes from the trip theme; "currentColor" only if the variable is somehow missing.
    const route = getComputedStyle(el!).getPropertyValue("--c-primary").trim() || "currentColor";
    L.polyline(routeLatLngs(day, homeBase), { color: route, weight: 3, opacity: 0.85, dashArray: "6, 6" }).addTo(layer);
    const markers = stopMarkers(day, homeBase);
    markers.forEach((m, i) => {
      if (m.kind === "home") {
        const mk = L.marker([m.lat, m.lng], { icon: pin("H", "hotel"), title: homeBase?.name ?? "Base" }).addTo(layer!);
        const box = document.createElement("div");
        box.textContent = homeBase?.name ?? "Base del viaggio";
        mk.bindPopup(box);
        return;
      }
      const stop = day.stops[i - (homeBase ? 1 : 0)]!;
      const done = markerState(stop, checks) === "done";
      L.marker([m.lat, m.lng], { icon: pin(done ? "✓" : m.label, done ? "done" : ""), title: `${m.label}. ${stop.title}` })
        .on("click", () => onopen(stop.id))
        .addTo(layer!);
    });
  }

  function create() {
    if (map || !el) return;
    try {
      map = L.map(el, { scrollWheelZoom: false, dragging: !isTouch, zoomControl: true });
      const tiles = L.tileLayer(TILE_URL, {
        attribution: TILE_ATTRIBUTION,
        maxZoom: TILE_MAX_ZOOM,
      }).addTo(map);
      tiles.on("tileload", () => {
        tileOk = true;
        tileNotice = "";
      });
      tiles.on("tileerror", () => {
        if (!tileOk) console.error("DayMap: tile load failed");
        if (!tileOk) tileNotice = TILES_MSG;
      });
      layer = L.layerGroup().addTo(map);
      if (isTouch) map.on("click", () => enable());
      draw();
      fit();
    } catch (e) {
      console.error("DayMap: map creation failed", e);
      map?.remove();
      map = null;
      layer = null;
      tileNotice = "Mappa non disponibile";
    }
  }

  const TILES_MSG = "Mappa non disponibile offline";

  function enable() {
    if (!map || !isTouch) return;
    map.dragging.enable();
    active = true;
  }
  function disable() {
    if (!map || !isTouch) return;
    map.dragging.disable();
    active = false;
  }

  // "You are here" dot: the trip accent from the theme variable (currentColor if it is somehow missing).
  function hereColor(): string {
    return (el && getComputedStyle(el).getPropertyValue("--c-accent").trim()) || "currentColor";
  }

  function locate() {
    if (!navigator.geolocation) {
      geoNotice = "Posizione non disponibile su questo dispositivo";
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!map) return;
        const ll: [number, number] = [pos.coords.latitude, pos.coords.longitude];
        here?.remove();
        here = L.circleMarker(ll, { radius: 8, color: "#fff", weight: 3, fillColor: hereColor(), fillOpacity: 1 }).addTo(map);
        map.panTo(ll);
        geoNotice = "";
      },
      (err) => {
        console.error("DayMap: geolocation failed", err);
        geoNotice = "Posizione non disponibile: controlla i permessi di Safari";
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  onMount(() => {
    const ro = new ResizeObserver(() => {
      if (!el || el.clientWidth === 0 || el.clientHeight === 0) return; // hidden: wait for real size
      if (!map) create();
      else {
        map.invalidateSize();
        fit();
      }
    });
    ro.observe(el!);
    const outside = (e: Event) => {
      if (active && el && !el.contains(e.target as Node)) disable();
    };
    const twoFingers = (e: TouchEvent) => {
      if (e.touches.length >= 2) map?.dragging.enable();
    };
    const twoEnd = (e: TouchEvent) => {
      if (!active && e.touches.length < 2) map?.dragging.disable();
    };
    document.addEventListener("touchstart", outside, { passive: true });
    el!.addEventListener("touchstart", twoFingers, { passive: true });
    el!.addEventListener("touchend", twoEnd, { passive: true });
    if (!navigator.onLine) tileNotice = TILES_MSG;
    // Back online: drop the offline notice; a tile error will bring a notice back if tiles still fail.
    const online = () => {
      if (tileNotice === TILES_MSG) tileNotice = "";
      map?.eachLayer((l) => (l instanceof L.TileLayer ? l.redraw() : undefined));
    };
    window.addEventListener("online", online);
    return () => {
      window.removeEventListener("online", online);
      ro.disconnect();
      document.removeEventListener("touchstart", outside);
      map?.remove();
      map = null;
      layer = null;
    };
  });

  // Redraw markers when checks or the day change; the view is only re-fitted on size change or "Centra".
  $effect(() => {
    day;
    homeBase;
    checks;
    draw();
  });
</script>

<div class="map-card">
  <div class="map-bar">
    <span class="map-bar-title">Mappa del giorno</span>
    <span class="map-actions">
      <button type="button" class="map-btn" onclick={fit}>Centra</button>
      <button type="button" class="map-btn" onclick={locate}>Dove sono</button>
    </span>
  </div>
  <div class="day-map-wrap">
    <div class="day-map" class:active bind:this={el}></div>
    {#if tileNotice || geoNotice}
      <div class="map-notices">
        {#if tileNotice}<div class="map-notice" role="status">{tileNotice}</div>{/if}
        {#if geoNotice}
          <div class="map-notice map-notice-geo" role="status">
            <span>{geoNotice}</span>
            <button type="button" class="map-notice-close" aria-label="Chiudi avviso" onclick={() => (geoNotice = "")}>×</button>
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .day-map :global(.leaflet-tile-pane) {
    filter: saturate(0.75) contrast(0.95);
  }
  /* 44 px touch targets for the zoom buttons. */
  .day-map:global(.leaflet-touch) :global(.leaflet-bar a) {
    width: 44px;
    height: 44px;
    line-height: 44px;
    font-size: 20px;
  }
</style>
